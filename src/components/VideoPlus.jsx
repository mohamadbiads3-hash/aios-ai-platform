import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { saveTextFile, saveBlobFile } from '../fileExport'
import { fetchUrlText } from '../weblive'
import { srtFromScenes, splitLessonToScenes } from '../lib/educationLab'

const primaryBtn = 'btn-primary text-white rounded-lg px-3.5 py-2 text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-40'
const ghostBtn = 'inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] font-bold text-slate-200 hover:text-white disabled:opacity-40 transition'
const fieldCls = 'w-full rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12.5px] text-slate-100 outline-none'
const labelCls = 'block text-[10.5px] font-bold text-slate-400 mb-1'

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

function speak(text, { lang = 'ar-SA', pitch = 1, rate = 1 } = {}) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { resolve(); return }
    const chunks = String(text || '').match(/[^.!?؟\n]{1,180}(?:[.!?؟]|$)/g) || [String(text || '')]
    let i = 0
    const next = () => {
      if (i >= chunks.length) { resolve(); return }
      const u = new SpeechSynthesisUtterance(chunks[i]); i += 1
      u.lang = lang; u.pitch = pitch; u.rate = rate
      const v = window.speechSynthesis.getVoices().find((x) => (x.lang || '').startsWith(lang.slice(0, 2)))
      if (v) u.voice = v
      u.onend = next; u.onerror = next
      window.speechSynthesis.speak(u)
    }
    next()
  })
}
const stopSpeak = () => { try { window.speechSynthesis?.cancel() } catch { /* ignore */ } }

function recordStream(stream, durMs) {
  return new Promise((resolve) => {
    const mime = window.MediaRecorder?.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm'
    let rec
    try { rec = new MediaRecorder(stream, { mimeType: mime }) } catch { resolve(null); return }
    const chunks = []
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
    rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
    rec.start(200)
    window.setTimeout(() => { try { rec.stop() } catch { /* ignore */ } }, Math.max(200, durMs))
  })
}

const CONCEPTS = [
  { id: 'gravity', label: 'سقوط حر وارتداد' },
  { id: 'pendulum', label: 'بندول' },
  { id: 'wave', label: 'رسم دالة متحركة' },
  { id: 'heart', label: 'قلب نابض' },
  { id: 'water', label: 'دورة الماء' },
  { id: 'volcano', label: 'ثوران بركان' },
]

function drawConcept(g, W, H, type, t) {
  g.fillStyle = '#0B101E'; g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(148,163,184,.18)'; g.lineWidth = 1
  for (let i = 0; i <= 12; i += 1) { g.beginPath(); g.moveTo((W / 12) * i, 0); g.lineTo((W / 12) * i, H); g.stroke() }
  for (let i = 0; i <= 6; i += 1) { g.beginPath(); g.moveTo(0, (H / 6) * i); g.lineTo(W, (H / 6) * i); g.stroke() }
  if (type === 'gravity') {
    const ground = H - 46
    g.strokeStyle = '#34d399'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, ground); g.lineTo(W, ground); g.stroke()
    const period = 2.4
    const lt = t % period
    const half = period / 2
    const top = 56
    let yy
    if (lt < half) { const k = lt / half; yy = top + (ground - top) * k * k }
    else { const k = (lt - half) / half; yy = ground - (ground - top) * (1 - k * k) }
    g.fillStyle = '#fbbf24'
    g.beginPath(); g.arc(150, yy, 16, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#94a3b8'; g.font = '13px sans-serif'
    g.fillText('سقوط حر ثم ارتداد: تتزايد السرعة مع الزمن', 24, 30)
  } else if (type === 'pendulum') {
    const cx = W / 2; const cy = 46; const L = H - 130
    const ang = 0.85 * Math.sin(t * 1.9)
    const bx = cx + Math.sin(ang) * L; const by = cy + Math.cos(ang) * L
    g.strokeStyle = '#e2e8f0'; g.lineWidth = 2
    g.beginPath(); g.moveTo(cx - 120, cy); g.lineTo(cx + 120, cy); g.stroke()
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(bx, by); g.stroke()
    g.fillStyle = '#818cf8'; g.beginPath(); g.arc(bx, by, 15, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#94a3b8'; g.font = '13px sans-serif'; g.fillText('حركة توافقية بسيطة', 24, 30)
  } else if (type === 'wave') {
    const prog = Math.min(1, (t % 6) / 5)
    g.strokeStyle = '#818cf8'; g.lineWidth = 3; g.beginPath()
    for (let px = 0; px <= W * prog; px += 4) {
      const x = (px / W) * 12 - 6
      const y = Math.sin(x) * x * 0.6
      const py = H / 2 - y * 22
      if (px === 0) g.moveTo(px, py); else g.lineTo(px, py)
    }
    g.stroke()
    g.strokeStyle = 'rgba(226,232,240,.6)'; g.lineWidth = 1.5
    g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke()
    g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke()
    g.fillStyle = '#94a3b8'; g.font = '13px sans-serif'; g.fillText('y = sin(x) × x', 24, 30)
  } else if (type === 'heart') {
    const beat = 1 + 0.14 * Math.sin(t * 5.2)
    const cx = W / 2; const cy = H / 2 + 16
    g.save(); g.translate(cx, cy); g.scale(beat, beat)
    g.fillStyle = '#f43f5e'
    g.beginPath()
    g.moveTo(0, 74)
    g.bezierCurveTo(-95, 6, -52, -78, 0, -34)
    g.bezierCurveTo(52, -78, 95, 6, 0, 74)
    g.fill(); g.restore()
    g.fillStyle = '#fecdd3'; g.font = '14px sans-serif'; g.textAlign = 'center'
    g.fillText('قلب ينبض', cx, cy + 130); g.textAlign = 'left'
  } else if (type === 'water') {
    const cycle = (t % 8) / 8
    g.fillStyle = '#1d4ed8'
    g.beginPath(); g.ellipse(W * 0.5, H - 62, 190, 34, 0, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#fbbf24'; g.beginPath(); g.arc(W * 0.82, 62, 30, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#bae6fd'
    for (let i = 0; i < 7; i += 1) {
      const x = W * (0.22 + i * 0.09)
      const y = 120 + Math.sin(cycle * Math.PI * 2 + i) * 10
      g.beginPath(); g.ellipse(x, y, 34, 16, 0, 0, Math.PI * 2); g.fill()
    }
    g.strokeStyle = '#7dd3fc'; g.lineWidth = 2
    for (let i = 0; i < 5; i += 1) {
      const x = W * (0.28 + i * 0.11)
      const yy = 190 + ((cycle * 260 + i * 37) % 150)
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x - 4, yy + 18); g.stroke()
    }
    g.fillStyle = '#94a3b8'; g.font = '13px sans-serif'; g.fillText('تبخر ← تكاثف ← هطول', 24, 30)
  } else if (type === 'volcano') {
    const ground = H - 70
    g.fillStyle = '#78350f'
    g.beginPath(); g.moveTo(W / 2 - 150, ground); g.lineTo(W / 2 - 34, ground - 130); g.lineTo(W / 2 + 34, ground - 130); g.lineTo(W / 2 + 150, ground); g.closePath(); g.fill()
    g.fillStyle = '#fb923c'
    g.beginPath(); g.ellipse(W / 2, ground - 128, 34, 12, 0, 0, Math.PI * 2); g.fill()
    for (let i = 0; i < 26; i += 1) {
      const seed = i * 47.3
      const lt = ((t * 0.55 + seed) % 1.6)
      const y = ground - 132 - lt * 150
      const x = W / 2 + Math.sin(seed * 7 + t) * (14 + lt * 42)
      g.fillStyle = lt < 0.3 ? '#fdba74' : 'rgba(148,163,184,.75)'
      g.beginPath(); g.arc(x, y, 3 + lt * 6, 0, Math.PI * 2); g.fill()
    }
    g.fillStyle = '#94a3b8'; g.font = '13px sans-serif'; g.fillText('ثوران بركاني', 24, 30)
  }
}

export default function VideoPlus({ ask, pushToast, onUseScenes, onShortPlan }) {
  const [tool, setTool] = useState('scenario')
  const [busy, setBusy] = useState(false)

  // سيناريو
  const [lessonText, setLessonText] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [scenes, setScenes] = useState([])
  const [captionIdx, setCaptionIdx] = useState(-1)
  const [dubLang, setDubLang] = useState('en')
  const [dubTexts, setDubTexts] = useState([])
  const [videoQuiz, setVideoQuiz] = useState([])
  const [videoQuizPicked, setVideoQuizPicked] = useState({})

  // مشغل تفاعلي
  const [playerUrl, setPlayerUrl] = useState('')
  const [playerName, setPlayerName] = useState('')
  const playerRef = useRef(null)
  const [points, setPoints] = useState([])
  const [activePoint, setActivePoint] = useState(null)
  const [pointText, setPointText] = useState('')
  const [pointKind, setPointKind] = useState('question')
  const [choiceA, setChoiceA] = useState('')
  const [choiceASec, setChoiceASec] = useState('')
  const [choiceB, setChoiceB] = useState('')
  const [choiceBSec, setChoiceBSec] = useState('')
  const [pointAnswer, setPointAnswer] = useState('')
  const [pointReply, setPointReply] = useState('')
  const [trimStart, setTrimStart] = useState(null)
  const [trimEnd, setTrimEnd] = useState(null)
  const [trimBusy, setTrimBusy] = useState(false)
  const pointsRef = useRef([])
  const lastPointIdRef = useRef('')

  useEffect(() => { pointsRef.current = points }, [points])

  const loadPoints = (name) => {
    try { setPoints(JSON.parse(localStorage.getItem(`aios_video_points_${name}`) || '[]')) } catch { setPoints([]) }
  }
  const savePoints = (next) => {
    setPoints(next)
    try { localStorage.setItem(`aios_video_points_${playerName}`, JSON.stringify(next)) } catch { /* ignore */ }
  }

  const withBusy = async (label, fn) => {
    setBusy(label)
    try { return await fn() } catch (e) { pushToast(`تعذّر: ${e?.message || e?.say || 'خطأ'}`, 'warn'); return null } finally { setBusy('') }
  }

  const askJson = async (system, user) => {
    const raw = await ask(system, user)
    const sStr = String(raw || '')
    const s = sStr.indexOf('{'); const e = sStr.lastIndexOf('}')
    if (s < 0 || e <= s) throw new Error('لم يرجع النموذج JSON صالحًا')
    return JSON.parse(sStr.slice(s, e + 1))
  }

  const genScenario = () => withBusy('يكتب السيناريو…', async () => {
    let text = lessonText.trim()
    if (sourceUrl.trim()) {
      const fetched = await fetchUrlText(sourceUrl.trim())
      text = fetched?.notes || ''
      if (!text) throw new Error('تعذّر جلب محتوى الرابط')
    }
    if (text.length < 30) throw new Error('الصق نص الدرس أو رابط صفحة فيه محتوى كافٍ')
    try {
      const data = await askJson(
        'أنت كاتب سيناريوهات فيديو تعليمي. أعد JSON فقط {"scenes":[{"promptEn":"English video prompt for this scene","narrationAr":"تعليق عربي قصير لهذا المشهد","durSec":6}]} من 4 إلى 8 مشاهد متسلسلة.',
        `حوّل الدرس التالي إلى مشاهد فيديو:\n\n${text.slice(0, 10000)}`,
      )
      const list = (data.scenes || []).filter((s) => s.narrationAr || s.promptEn).map((s) => ({
        promptEn: String(s.promptEn || s.narrationAr || ''),
        narration: String(s.narrationAr || s.promptEn || ''),
        durSec: Math.max(3, Math.min(20, Number(s.durSec) || 6)),
      }))
      if (list.length) { setScenes(list); return list }
      throw new Error('empty')
    } catch {
      const list = splitLessonToScenes(text, 6).map((s) => ({ promptEn: s.narration, narration: s.narration, durSec: 6 }))
      setScenes(list)
      pushToast('بُني السيناريو محليًا بتقسيم النص (النموذج لم يرجع JSON)', 'info')
      return list
    }
  })

  const playNarration = async (texts, lang = 'ar-SA') => {
    stopSpeak()
    for (let i = 0; i < texts.length; i += 1) {
      setCaptionIdx(i)
      // eslint-disable-next-line no-await-in-loop
      await speak(texts[i], { pitch: 1, lang })
    }
    setCaptionIdx(-1)
  }

  const cumTimes = scenes.reduce((acc, s, i) => {
    const start = acc.length ? acc[acc.length - 1].end : 0
    acc.push({ start, end: start + (Number(s.durSec) || 6) })
    return acc
  }, [])

  // مفاهيم متحركة
  const [concept, setConcept] = useState('gravity')
  const [conceptPlaying, setConceptPlaying] = useState(false)
  const [conceptRec, setConceptRec] = useState(false)
  const conceptRef = useRef(null)
  const conceptRaf = useRef(0)

  useEffect(() => {
    if (!conceptPlaying) { cancelAnimationFrame(conceptRaf.current); return undefined }
    const cv = conceptRef.current
    if (!cv) return undefined
    const g = cv.getContext('2d')
    const t0 = performance.now()
    const loop = (now) => {
      drawConcept(g, cv.width, cv.height, concept, (now - t0) / 1000)
      conceptRaf.current = requestAnimationFrame(loop)
    }
    conceptRaf.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(conceptRaf.current)
  }, [conceptPlaying, concept])

  const recordConcept = async () => {
    const cv = conceptRef.current
    if (!cv) return
    setConceptPlaying(true)
    setConceptRec(true)
    const stream = cv.captureStream(30)
    const blob = await recordStream(stream, 5000)
    setConceptRec(false)
    if (blob) { await saveBlobFile(blob, `مفهوم-${concept}.webm`); pushToast('نُزّل الفيديو المتحرك (5 ثوانٍ)', 'ok') }
    else pushToast('تعذّر التسجيل في هذا المتصفح', 'warn')
  }

  // أفاتار + حوار + موسيقى
  const [avatarText, setAvatarText] = useState('')
  const [avatarSpeaking, setAvatarSpeaking] = useState(false)
  const [mouthOpen, setMouthOpen] = useState(false)
  const mouthTimer = useRef(null)
  const [dialogueText, setDialogueText] = useState('المعلم: ما هو التمثيل الضوئي؟\nالطالب: هو العملية التي يصنع بها النبات غذاءه.\nالمعلم: أحسنت، وما مدخلاته؟\nالطالب: ضوء الشمس والماء وثاني أكسيد الكربون.')
  const [dialogueIdx, setDialogueIdx] = useState(-1)
  const audioCtxRef = useRef(null)
  const musicNodesRef = useRef(null)
  const [musicOn, setMusicOn] = useState(false)

  const startAvatar = async () => {
    setAvatarSpeaking(true)
    mouthTimer.current = window.setInterval(() => setMouthOpen((v) => !v), 140)
    await speak(avatarText, { pitch: 1.05 })
    window.clearInterval(mouthTimer.current)
    setAvatarSpeaking(false); setMouthOpen(false)
  }

  const playDialogue = async () => {
    const lines = dialogueText.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(المعلم|الطالب|الراوي|المعلمة)[:：]\s*(.*)$/)
      return m ? { who: m[1], text: m[2] } : { who: 'المقدم', text: l }
    })
    for (let i = 0; i < lines.length; i += 1) {
      setDialogueIdx(i)
      // eslint-disable-next-line no-await-in-loop
      await speak(lines[i].text, { pitch: lines[i].who.includes('طالب') ? 1.35 : 0.85 })
    }
    setDialogueIdx(-1)
  }

  const toggleMusic = () => {
    if (musicOn) {
      musicNodesRef.current?.forEach((o) => { try { o.stop() } catch { /* ignore */ } })
      musicNodesRef.current = null
      setMusicOn(false)
      return
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      const ctx = audioCtxRef.current || new Ctx()
      audioCtxRef.current = ctx
      const gain = ctx.createGain(); gain.gain.value = 0.05; gain.connect(ctx.destination)
      const nodes = [261.6, 329.6, 392.0].map((f) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f
        o.connect(gain); o.start(); return o
      })
      musicNodesRef.current = nodes
      setMusicOn(true)
    } catch { pushToast('الصوت غير متاح في هذا المتصفح', 'warn') }
  }

  const playSfx = (kind) => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      const ctx = audioCtxRef.current || new Ctx()
      audioCtxRef.current = ctx
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.connect(g); g.connect(ctx.destination)
      const t = ctx.currentTime
      if (kind === 'pop') { o.frequency.setValueAtTime(620, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.12) }
      else if (kind === 'whoosh') { o.type = 'sawtooth'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(720, t + 0.3); g.gain.value = 0.05 }
      else if (kind === 'chime') { o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1174, t + 0.18) }
      else { o.frequency.value = 440 }
      g.gain.setValueAtTime(0.12, t)
      g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'chime' ? 0.7 : 0.35))
      o.start(t); o.stop(t + 0.8)
    } catch { /* ignore */ }
  }

  // تحويلات فيديو
  const [drawImgUrl, setDrawImgUrl] = useState('')
  const [motionPt, setMotionPt] = useState({ x: 50, y: 50 })
  const drawCanvasRef = useRef(null)
  const [chromaUrl, setChromaUrl] = useState('')
  const [chromaBg, setChromaBg] = useState('')
  const [upscaleUrl, setUpscaleUrl] = useState('')
  const [upscaleScale, setUpscaleScale] = useState(1.5)
  const [convertBusy, setConvertBusy] = useState('')
  const [lectureAudioUrl, setLectureAudioUrl] = useState('')
  const [lectureLines, setLectureLines] = useState('')
  const [lectureIdx, setLectureIdx] = useState(-1)
  const lectureCanvasRef = useRef(null)
  const lectureAudioRef = useRef(null)

  const recordVideoTransform = async (sourceUrl, drawFrame, outName, scale = 1) => {
    setConvertBusy(outName)
    try {
      const v = document.createElement('video')
      v.crossOrigin = 'anonymous'; v.src = sourceUrl; v.muted = true; v.playsInline = true
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej })
      const cv = document.createElement('canvas')
      cv.width = Math.round((v.videoWidth || 640) * scale); cv.height = Math.round((v.videoHeight || 360) * scale)
      const g = cv.getContext('2d')
      const stream = cv.captureStream(30)
      const durMs = Math.min(120000, Math.round((v.duration || 5) * 1000))
      const recPromise = recordStream(stream, durMs)
      await v.play().catch(() => {})
      await new Promise((resolve) => {
        const frame = () => {
          if (v.ended || v.currentTime >= v.duration) { resolve(); return }
          drawFrame(g, v, cv.width, cv.height)
          requestAnimationFrame(frame)
        }
        frame()
      })
      const blob = await recPromise
      if (blob) { await saveBlobFile(blob, outName); pushToast('نُزّل الفيديو المحوّل', 'ok') }
      else pushToast('تعذّر تسجيل التحويل في هذا المتصفح', 'warn')
    } catch (e) {
      pushToast(`تعذّر التحويل: ${e?.message || 'خطأ'}`, 'warn')
    } finally { setConvertBusy('') }
  }

  const recordDrawing = async () => {
    const cv = drawCanvasRef.current
    if (!cv || !drawImgUrl) return
    setConvertBusy('draw')
    try {
      const img = new Image()
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = drawImgUrl })
      const g = cv.getContext('2d')
      const stream = cv.captureStream(30)
      const recPromise = recordStream(stream, 5000)
      const t0 = performance.now()
      await new Promise((resolve) => {
        const frame = (now) => {
          const p = Math.min(1, (now - t0) / 5000)
          const scale = 1 + p * 0.7
          const dw = cv.width * scale; const dh = cv.height * scale
          const ox = (motionPt.x / 100) * cv.width; const oy = (motionPt.y / 100) * cv.height
          const dx = ox - (motionPt.x / 100) * dw; const dy = oy - (motionPt.y / 100) * dh
          g.fillStyle = '#0B101E'; g.fillRect(0, 0, cv.width, cv.height)
          g.drawImage(img, dx, dy, dw, dh)
          if (p < 1) requestAnimationFrame(frame); else resolve()
        }
        requestAnimationFrame(frame)
      })
      const blob = await recPromise
      if (blob) { await saveBlobFile(blob, 'رسمة-متحركة.webm'); pushToast('نُزّلت الرسمة المتحركة', 'ok') }
    } catch { pushToast('تعذّر تحريك الصورة', 'warn') } finally { setConvertBusy('') }
  }

  const recordLecture = async () => {
    const cv = lectureCanvasRef.current
    const au = lectureAudioRef.current
    if (!cv || !au || !lectureAudioUrl) return
    setConvertBusy('lecture')
    try {
      const lines = lectureLines.split('\n').map((l) => l.trim()).filter(Boolean)
      if (!lines.length) throw new Error('اكتب أسطر العرض أولًا')
      const ctx = new (window.AudioContext || window.webkitAudioContext)()
      const arr = await (await fetch(lectureAudioUrl)).arrayBuffer()
      const buffer = await ctx.decodeAudioData(arr)
      const dest = ctx.createMediaStreamDestination()
      const src = ctx.createBufferSource(); src.buffer = buffer
      src.connect(dest); src.connect(ctx.destination)
      const g = cv.getContext('2d')
      const stream = cv.captureStream(30)
      const audioTrack = dest.stream.getAudioTracks()[0]
      if (audioTrack) stream.addTrack(audioTrack)
      const durMs = Math.round(buffer.duration * 1000)
      const recPromise = recordStream(stream, durMs)
      const t0 = performance.now()
      src.start()
      await new Promise((resolve) => {
        const frame = (now) => {
          const elapsed = (now - t0) / 1000
          const idx = Math.min(lines.length - 1, Math.floor((elapsed / buffer.duration) * lines.length))
          setLectureIdx(idx)
          const grad = g.createLinearGradient(0, 0, cv.width, cv.height)
          grad.addColorStop(0, '#0B101E'); grad.addColorStop(1, '#1E1B4B')
          g.fillStyle = grad; g.fillRect(0, 0, cv.width, cv.height)
          g.fillStyle = '#a5b4fc'; g.font = 'bold 22px sans-serif'; g.textAlign = 'center'
          g.fillText(`المشهد ${idx + 1} / ${lines.length}`, cv.width / 2, 56)
          g.fillStyle = '#ffffff'; g.font = 'bold 34px sans-serif'
          const words = String(lines[idx]).split(' ')
          const rows = []
          let row = ''
          for (const w of words) { if ((row + ' ' + w).length > 26) { rows.push(row); row = w } else row = row ? `${row} ${w}` : w }
          if (row) rows.push(row)
          rows.slice(0, 5).forEach((r, ri) => g.fillText(r, cv.width / 2, cv.height / 2 - 30 + ri * 44))
          g.textAlign = 'left'
          if (elapsed < buffer.duration) requestAnimationFrame(frame); else resolve()
        }
        frame()
      })
      const blob = await recPromise
      setLectureIdx(-1)
      if (blob) { await saveBlobFile(blob, 'محاضرة-مصورة.webm'); pushToast('نُزّلت المحاضرة المصورة مع الصوت', 'ok') }
      else pushToast('تعذّر التسجيل في هذا المتصفح', 'warn')
    } catch (e) {
      pushToast(`تعذّر إنشاء المحاضرة المصورة: ${e?.message || 'خطأ'}`, 'warn')
    } finally { setConvertBusy('') }
  }

  const onPlayerTime = () => {
    const v = playerRef.current
    if (!v || activePoint) return
    const pt = pointsRef.current.filter((p) => !p._done && p.time <= v.currentTime && v.currentTime - p.time < 1.2).sort((a, b) => a.time - b.time)[0]
    if (pt) {
      v.pause()
      setActivePoint(pt)
      setPointReply('')
    }
  }

  const resolvePoint = (seekTo) => {
    if (!activePoint) return
    const next = points.map((p) => (p.id === activePoint.id ? { ...p, _done: true } : p))
    savePoints(next)
    setActivePoint(null)
    const v = playerRef.current
    if (v) {
      if (typeof seekTo === 'number') v.currentTime = seekTo
      v.play().catch(() => {})
    }
  }

  const exportTrim = async () => {
    const v = playerRef.current
    if (!v || trimStart == null || trimEnd == null || trimEnd <= trimStart) { pushToast('حدّد بداية ونهاية المقطع أولًا', 'warn'); return }
    setTrimBusy('trim')
    try {
      const stream = v.captureStream ? v.captureStream() : v.mozCaptureStream?.()
      if (!stream) throw new Error('المتصفح لا يدعم التقاط الفيديو')
      v.currentTime = trimStart
      await v.play()
      const durMs = Math.round((trimEnd - trimStart) * 1000)
      const recPromise = recordStream(stream, durMs)
      await new Promise((res) => {
        const iv = window.setInterval(() => { if (v.currentTime >= trimEnd || v.ended) { window.clearInterval(iv); res() } }, 120)
      })
      v.pause()
      const blob = await recPromise
      if (blob) { await saveBlobFile(blob, `مقطع-${Math.round(trimStart)}-${Math.round(trimEnd)}.webm`); pushToast('نُزّل المقطع المقتطع (WebM)', 'ok') }
    } catch (e) { pushToast(`تعذّر التصدير: ${e?.message || 'خطأ'}`, 'warn') } finally { setTrimBusy('') }
  }

  const tools = [
    { id: 'scenario', label: 'سيناريو من درس/رابط', icon: 'Film' },
    { id: 'concepts', label: 'مفاهيم متحركة', icon: 'FlaskConical' },
    { id: 'interactive', label: 'مشغل تفاعلي وقص', icon: 'Gamepad2' },
    { id: 'avatar', label: 'أفاتار وحوارات وموسيقى', icon: 'Mic' },
    { id: 'transform', label: 'تحويلات فيديو', icon: 'Wand2' },
  ]

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="أدوات مختبر الفيديو">
        {tools.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tool === t.id} onClick={() => setTool(t.id)} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[11.5px] font-bold transition ${tool === t.id ? 'bg-emerald-400 text-[#052e22] shadow-lg shadow-emerald-500/20' : 'border border-white/[0.09] bg-white/[0.03] text-slate-300 hover:text-white'}`}>
            <Icon name={t.icon} size={13} /> {t.label}
          </button>
        ))}
        {busy && <span className="ms-auto inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 text-[11px] font-bold text-indigo-200"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-300" /> {busy}</span>}
      </div>

      {tool === 'scenario' && (
        <Card icon="Film" title="سيناريو فيديو من درس أو رابط — تعليق وترجمة ودبلجة">
          <label className={labelCls} htmlFor="vp-lesson">نص الدرس (أو اتركه واجلب من رابط)</label>
          <textarea id="vp-lesson" value={lessonText} onChange={(e) => setLessonText(e.target.value)} rows={4} placeholder="الصق نص الدرس هنا…" className={fieldCls} />
          <div className="flex flex-wrap gap-2 mt-2">
            <input dir="ltr" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://… رابط مقال يتحول إلى مشاهد" className="flex-1 min-w-[220px] rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] text-slate-100 outline-none text-left" />
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className={primaryBtn} disabled={!!busy} onClick={genScenario}>ولّد السيناريو</button>
            {scenes.length > 0 && (
              <>
                <button type="button" className={ghostBtn} onClick={() => playNarration(scenes.map((s) => s.narration))}><Icon name="Play" size={13} /> تشغيل التعليق مع الترجمة</button>
                <button type="button" className={ghostBtn} onClick={() => stopSpeak()}>إيقاف</button>
                <button type="button" className={ghostBtn} disabled={!!busy} onClick={() => withBusy('يدبلج الترجمة…', async () => {
                  const langNames = { en: 'الإنجليزية', fr: 'الفرنسية', tr: 'التركية' }
                  const out = await ask(`ترجم أسلوب كل مشهد تالٍ إلى ${langNames[dubLang]}. أعد JSON فقط {"texts":["..."]} بنفس الترتيب والعدد.`, JSON.stringify(scenes.map((s) => s.narration)))
                  const sStr = String(out || '')
                  const sIdx = sStr.indexOf('{'); const eIdx = sStr.lastIndexOf('}')
                  const parsed = JSON.parse(sStr.slice(sIdx, eIdx + 1))
                  setDubTexts(Array.isArray(parsed.texts) ? parsed.texts.map(String) : [])
                  return parsed
                })}>دبلجة</button>
                <select value={dubLang} onChange={(e) => setDubLang(e.target.value)} className="rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 py-2 text-[11.5px] text-slate-100 outline-none" aria-label="لغة الدبلجة">
                  <option value="en">إنجليزية</option><option value="fr">فرنسية</option><option value="tr">تركية</option>
                </select>
                {dubTexts.length > 0 && <button type="button" className={ghostBtn} onClick={() => playNarration(dubTexts, dubLang === 'en' ? 'en-US' : dubLang === 'fr' ? 'fr-FR' : 'tr-TR')}>تشغيل المدبلج</button>}
              </>
            )}
          </div>

          {scenes.length > 0 && (
            <>
              <div className="relative mt-4 rounded-2xl border border-white/[0.1] bg-gradient-to-b from-indigo-950/60 to-black/60 min-h-36 flex items-center justify-center p-4 overflow-hidden">
                <p className="text-center text-[22px] font-black text-white leading-relaxed px-4">
                  {captionIdx >= 0 ? scenes[captionIdx]?.narration : 'معاينة الترجمة أثناء تشغيل التعليق'}
                </p>
                <span className="absolute bottom-2 right-3 text-[9px] text-slate-500">معاينة الترجمة — التصدير النهائي للترجمة المدمجة يتم عبر ملف SRT</span>
              </div>
              <div className="mt-3 space-y-2">
                {scenes.map((s, i) => (
                  <div key={i} className={`rounded-xl border px-3 py-2.5 ${captionIdx === i ? 'border-indigo-400/40 bg-indigo-500/10' : 'border-white/[0.07] bg-white/[0.02]'}`}>
                    <div className="flex items-center gap-2">
                      <b className="text-indigo-200 text-[11px]">مشهد {i + 1}</b>
                      <span className="text-[10px] text-slate-500">{cumTimes[i]?.start.toFixed(0)}s ← {cumTimes[i]?.end.toFixed(0)}s</span>
                      <span className="flex-1" />
                      <input type="number" min="3" max="30" value={s.durSec} aria-label={`مدة المشهد ${i + 1}`} onChange={(e) => setScenes(scenes.map((x, xi) => xi === i ? { ...x, durSec: Math.max(3, Number(e.target.value) || 6) } : x))} className="w-16 rounded-lg border border-white/[0.09] bg-black/25 px-2 py-1 text-[11px] text-slate-100 outline-none" />
                      <span className="text-[10px] text-slate-500">ث</span>
                      <button type="button" aria-label={`حذف المشهد ${i + 1}`} className="text-slate-500 hover:text-rose-300 p-1" onClick={() => setScenes(scenes.filter((_, xi) => xi !== i))}><Icon name="Trash2" size={13} /></button>
                    </div>
                    <textarea value={s.narration} onChange={(e) => setScenes(scenes.map((x, xi) => xi === i ? { ...x, narration: e.target.value } : x))} rows={2} className={`${fieldCls} mt-2`} aria-label={`تعليق المشهد ${i + 1}`} />
                    <p className="mt-1 text-[10px] text-slate-500 leading-relaxed" dir="ltr">{s.promptEn}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 mt-3">
                <button type="button" className={primaryBtn} onClick={() => onUseScenes?.(scenes)}>استخدم كمشاهد في الاستوديو الحقيقي</button>
                <button type="button" className={ghostBtn} onClick={() => onShortPlan?.(scenes)}>نسخة مختصرة 30 ثانية</button>
                <button type="button" className={ghostBtn} onClick={async () => {
                  const withTimes = scenes.map((s, i) => ({ narration: s.narration, startSec: cumTimes[i]?.start || 0, endSec: cumTimes[i]?.end || 6 }))
                  await saveTextFile(srtFromScenes(withTimes), 'ترجمة-الفيديو.srt', 'text/plain;charset=utf-8')
                  pushToast('نُزّل ملف الترجمة SRT', 'ok')
                }}>تنزيل SRT</button>
                <button type="button" className={ghostBtn} disabled={!!busy} onClick={() => withBusy('يولّد اختبار الفيديو…', async () => {
                  const data = await askJson2(ask, `من مشاهد الفيديو التالية ولّد 5 أسئلة اختيار من متعدد مع الإجابة والتفسير. أعد JSON فقط {"questions":[{"q":"","options":["","","",""],"answerIndex":0,"explanation":""}]}\n\n${scenes.map((s, i) => `مشهد ${i + 1}: ${s.narration}`).join('\n')}`)
                  setVideoQuiz((data.questions || []).filter((q) => q.q && Array.isArray(q.options)))
                  setVideoQuizPicked({})
                  return data
                })}>اختبار من الفيديو</button>
              </div>
              {videoQuiz.length > 0 && (
                <div className="mt-4 space-y-2">
                  <p className="text-[12px] font-extrabold text-white">اختبار ما بعد الفيديو ({Object.values(videoQuizPicked).filter(Boolean).length} إجابة صحيحة من {videoQuiz.length})</p>
                  {videoQuiz.map((q, qi) => (
                    <div key={qi} className="rounded-xl border border-white/[0.08] bg-black/20 p-3">
                      <p className="text-[12.5px] font-bold text-slate-100">{qi + 1}. {q.q}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(q.options || []).map((op, oi) => {
                          const picked = videoQuizPicked[qi]
                          const cls = picked === undefined ? 'border-white/[0.1] text-slate-200 hover:border-indigo-300/40' : oi === q.answerIndex ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-100' : picked === oi ? 'border-rose-400/50 bg-rose-500/10 text-rose-100' : 'border-white/[0.07] text-slate-500'
                          return <button key={oi} type="button" disabled={picked !== undefined} onClick={() => setVideoQuizPicked((prev) => ({ ...prev, [qi]: oi }))} className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${cls}`}>{op}</button>
                        })}
                      </div>
                      {videoQuizPicked[qi] !== undefined && q.explanation && <p className="mt-1.5 text-[11px] text-slate-400">{q.explanation}</p>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Card>
      )}

      {tool === 'concepts' && (
        <Card icon="FlaskConical" title="مفاهيم متحركة تُسجَّل كفيديو">
          <div className="flex flex-wrap gap-1.5 mb-3">
            {CONCEPTS.map((c) => (
              <button key={c.id} type="button" onClick={() => setConcept(c.id)} className={`rounded-full px-3 py-2 text-[11px] font-bold border transition ${concept === c.id ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100' : 'border-white/[0.09] text-slate-400 hover:text-white'}`}>{c.label}</button>
            ))}
          </div>
          <canvas ref={conceptRef} width={720} height={405} className="w-full rounded-xl border border-white/10 bg-[#0B101E]" />
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className={primaryBtn} onClick={() => setConceptPlaying((v) => !v)}>{conceptPlaying ? 'إيقاف' : 'تشغيل الحركة'}</button>
            <button type="button" className={ghostBtn} disabled={conceptRec} onClick={recordConcept}>{conceptRec ? 'يُسجّل الآن (5 ثوانٍ)…' : 'تسجيل 5 ثوانٍ وتنزيل WebM'}</button>
          </div>
          <p className="text-[10.5px] text-slate-500 mt-2">التسجيل فعلي من الكانفس مباشرة (CaptureStream) — جرّب كل مفهوم ثم نزّل مقطعه.</p>
        </Card>
      )}

      {tool === 'interactive' && (
        <div className="space-y-4">
          <Card icon="Gamepad2" title="مشغل فيديو تفاعلي: أسئلة واختيارات وتعليقات زمنية">
            <input
              type="file" accept="video/*" aria-label="اختر فيديو للمشغل التفاعلي"
              className="block w-full text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-indigo-100"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (!f) return
                if (playerUrl) URL.revokeObjectURL(playerUrl)
                setPlayerUrl(URL.createObjectURL(f)); setPlayerName(f.name); setActivePoint(null)
                try { setPoints(JSON.parse(localStorage.getItem(`aios_video_points_${f.name}`) || '[]')) } catch { setPoints([]) }
              }}
            />
            {playerUrl ? (
              <>
                <div className="relative mt-3">
                  <video ref={playerRef} src={playerUrl} controls className="w-full max-h-[380px] rounded-2xl border border-white/10 bg-black" onTimeUpdate={onPlayerTime} />
                  {activePoint && (
                    <div className="absolute inset-x-3 bottom-14 rounded-2xl border border-indigo-300/40 bg-[#0B101E]/95 backdrop-blur p-4 shadow-2xl">
                      {activePoint.type === 'question' && (
                        <>
                          <p className="text-[13px] font-extrabold text-white leading-relaxed">{activePoint.text}</p>
                          <div className="flex flex-wrap gap-2 mt-2.5">
                            <input value={pointReply} onChange={(e) => setPointReply(e.target.value)} placeholder="جوابك…" className={`${fieldCls} flex-1 min-w-[160px]`} />
                            <button type="button" className={primaryBtn} onClick={() => {
                              if (activePoint.answer) setPointReply(pointReply.trim().toLowerCase() === String(activePoint.answer).trim().toLowerCase() ? `صح! ${pointReply}` : `ليس بعد — الجواب: ${activePoint.answer}`)
                              else resolvePoint()
                            }}>تحقق وتابع</button>
                            <button type="button" className={ghostBtn} onClick={() => resolvePoint()}>تخطي ومتابعة</button>
                          </div>
                          {pointReply && activePoint.answer && <p className="mt-2 text-[11.5px] font-bold text-indigo-100">{pointReply}</p>}
                        </>
                      )}
                      {activePoint.type === 'choice' && (
                        <>
                          <p className="text-[13px] font-extrabold text-white">{activePoint.text}</p>
                          <div className="flex flex-wrap gap-2 mt-2.5">
                            {(activePoint.choices || []).map((c, i) => (
                              <button key={i} type="button" className={primaryBtn} onClick={() => resolvePoint(c.seek)}>{c.label}</button>
                            ))}
                          </div>
                        </>
                      )}
                      {activePoint.type === 'comment' && (
                        <>
                          <p className="text-[13px] leading-relaxed text-indigo-50">{activePoint.text}</p>
                          <button type="button" className={`${primaryBtn} mt-2.5`} onClick={() => resolvePoint()}>متابعة</button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid gap-2 sm:grid-cols-[130px_1fr] mt-3">
                  <select value={pointKind} onChange={(e) => setPointKind(e.target.value)} className={fieldCls} aria-label="نوع النقطة">
                    <option value="question">سؤال توقف</option>
                    <option value="choice">اختيار مسار</option>
                    <option value="comment">ملاحظة زمنية</option>
                  </select>
                  <input value={pointText} onChange={(e) => setPointText(e.target.value)} placeholder={pointKind === 'comment' ? 'نص الملاحظة عند هذه الدقيقة…' : 'نص السؤال أو عنوان الاختيار…'} className={fieldCls} />
                </div>
                {pointKind === 'question' && <input value={pointAnswer} onChange={(e) => setPointAnswer(e.target.value)} placeholder="الجواب الصحيح (اختياري للتحقق التلقائي)…" className={`${fieldCls} mt-2`} />}
                {pointKind === 'choice' && (
                  <div className="grid gap-2 sm:grid-cols-2 mt-2">
                    <div className="flex gap-2"><input value={choiceA} onChange={(e) => setChoiceA(e.target.value)} placeholder="الخيار الأول" className={fieldCls} /><input dir="ltr" type="number" value={choiceASec} onChange={(e) => setChoiceASec(e.target.value)} placeholder="الثانية" className="w-24 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] text-slate-100 outline-none" /></div>
                    <div className="flex gap-2"><input value={choiceB} onChange={(e) => setChoiceB(e.target.value)} placeholder="الخيار الثاني" className={fieldCls} /><input dir="ltr" type="number" value={choiceBSec} onChange={(e) => setChoiceBSec(e.target.value)} placeholder="الثانية" className="w-24 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] text-slate-100 outline-none" /></div>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-3">
                  <button type="button" className={primaryBtn} onClick={() => {
                    const v = playerRef.current
                    if (!v) return
                    if (!pointText.trim()) { pushToast('اكتب نص النقطة أولًا', 'warn'); return }
                    const pt = { id: `${Date.now()}`, time: Math.round(v.currentTime * 10) / 10, type: pointKind, text: pointText.trim(), answer: pointAnswer.trim() || undefined }
                    if (pointKind === 'choice') pt.choices = [{ label: choiceA.trim() || 'الخيار الأول', seek: Number(choiceASec) || 0 }, { label: choiceB.trim() || 'الخيار الثاني', seek: Number(choiceBSec) || 0 }]
                    savePoints([...points, pt].sort((a, b) => a.time - b.time))
                    setPointText(''); setPointAnswer(''); setChoiceA(''); setChoiceB(''); setChoiceASec(''); setChoiceBSec('')
                    pushToast(`أُضيفت نقطة عند ${pt.time} ثانية — ستظهر أثناء التشغيل`, 'ok')
                  }}>إضافة نقطة عند الزمن الحالي</button>
                  <button type="button" className={ghostBtn} onClick={() => {
                    const v = playerRef.current
                    if (!v?.duration) return
                    const added = []
                    for (let t = 300; t < v.duration; t += 300) added.push({ id: `${Date.now()}-${t}`, time: t, type: 'question', text: 'سؤال تركيز: لخّص باختصار أهم ما سبق في الفيديو' })
                    if (!added.length) { pushToast('الفيديو أقصر من 5 دقائق — لا فواصل انتباه بعد', 'warn'); return }
                    savePoints([...points, ...added].sort((a, b) => a.time - b.time))
                    pushToast(`أُضيفت ${added.length} فواصل انتباه كل 5 دقائق`, 'ok')
                  }}>فواصل انتباه كل 5 دقائق</button>
                </div>

                <div className="border-t border-white/[0.07] mt-4 pt-3">
                  <p className="text-[12px] font-extrabold text-white mb-2">قص مقطع للنشر (تسجيل فوري أثناء التشغيل)</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={ghostBtn} onClick={() => setTrimStart(Math.round((playerRef.current?.currentTime || 0) * 10) / 10)}>بداية = الآن ({trimStart ?? '—'}s)</button>
                    <button type="button" className={ghostBtn} onClick={() => setTrimEnd(Math.round((playerRef.current?.currentTime || 0) * 10) / 10)}>نهاية = الآن ({trimEnd ?? '—'}s)</button>
                    <button type="button" className={primaryBtn} disabled={trimBusy === 'trim'} onClick={exportTrim}>{trimBusy === 'trim' ? 'يُسجّل المقطع الآن…' : 'تصدير المقطع WebM'}</button>
                  </div>
                  <p className="text-[10.5px] text-slate-500 mt-1.5">التصدير تسجيل فعلي أثناء التشغيل بالزمن الحقيقي — اترك الفيديو يعمل حتى نهاية المقطع.</p>
                </div>

                {points.length > 0 && (
                  <div className="mt-3 space-y-1">
                    <p className="text-[11px] font-bold text-slate-300">نقاط الفيديو ({points.length}) — محفوظة لهذا الملف على جهازك</p>
                    {points.map((p) => (
                      <div key={p.id} className="flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-1.5">
                        <button type="button" className="text-[11px] font-bold text-indigo-200 shrink-0" dir="ltr" onClick={() => { const v = playerRef.current; if (v) { v.currentTime = p.time; v.play().catch(() => {}) } }}>{p.time}s</button>
                        <span className="flex-1 min-w-0 truncate text-[11.5px] text-slate-200">{p.type === 'choice' ? `اختيار: ${p.text}` : p.type === 'comment' ? `ملاحظة: ${p.text}` : `سؤال: ${p.text}`}</span>
                        <button type="button" aria-label="حذف النقطة" className="text-slate-500 hover:text-rose-300 p-1" onClick={() => savePoints(points.filter((x) => x.id !== p.id))}><Icon name="Trash2" size={13} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="mt-3 text-[12px] text-slate-400">اختر ملف فيديو من جهازك للبدء — ستظهر أدوات النقاط والقص فور تحميله.</p>
            )}
          </Card>
        </div>
      )}

      {tool === 'avatar' && (
        <div className="space-y-4">
          <Card icon="Mic" title="مقدّم ناطق (أفاتار) وحوار شخصيتين">
            <div className="flex flex-wrap gap-4 items-start">
              <svg viewBox="0 0 200 210" className="w-44 shrink-0 rounded-2xl border border-white/10 bg-gradient-to-b from-indigo-950/70 to-black/50" role="img" aria-label="أفاتار مقدّم">
                <ellipse cx="100" cy="196" rx="58" ry="26" fill="#6366F1" />
                <circle cx="100" cy="96" r="58" fill="#F1C27D" />
                <path d="M42 96 Q100 18 158 96 Q128 52 100 62 Q72 52 42 96Z" fill="#334155" />
                <circle cx="80" cy="94" r="5" fill="#1e293b" />
                <circle cx="120" cy="94" r="5" fill="#1e293b" />
                <path d="M66 78 Q80 70 94 76" stroke="#334155" strokeWidth="4" fill="none" strokeLinecap="round" />
                <path d="M106 76 Q120 70 134 78" stroke="#334155" strokeWidth="4" fill="none" strokeLinecap="round" />
                <ellipse cx="100" cy="126" rx="13" ry={avatarSpeaking ? (mouthOpen ? 11 : 5) : 4} fill="#7f1d1d" />
                <circle cx="62" cy="112" r="9" fill="rgba(244,114,182,.35)" />
                <circle cx="138" cy="112" r="9" fill="rgba(244,114,182,.35)" />
              </svg>
              <div className="flex-1 min-w-[240px]">
                <label className={labelCls} htmlFor="vp-avatar">نص كلام المقدّم</label>
                <textarea id="vp-avatar" value={avatarText} onChange={(e) => setAvatarText(e.target.value)} rows={3} placeholder="مرحبًا بكم في درس اليوم…" className={fieldCls} />
                <div className="flex gap-2 mt-2.5">
                  <button type="button" className={primaryBtn} disabled={!avatarText.trim()} onClick={startAvatar}>{avatarSpeaking ? 'يتكلم الآن…' : 'تشغيل الأفاتار'}</button>
                  <button type="button" className={ghostBtn} onClick={() => { stopSpeak(); window.clearInterval(mouthTimer.current); setAvatarSpeaking(false); setMouthOpen(false) }}>إيقاف</button>
                </div>
                <p className="text-[10.5px] text-slate-500 mt-2">حركة الفم إيقاعية تقريبية أثناء النطق (بلا تحليل صوتي حقيقي لشدة الصوت).</p>
              </div>
            </div>

            <div className="border-t border-white/[0.07] mt-5 pt-4">
              <label className={labelCls} htmlFor="vp-dialogue">حوار شخصيتين (صوت مختلف لكل متحدث)</label>
              <textarea id="vp-dialogue" value={dialogueText} onChange={(e) => setDialogueText(e.target.value)} rows={4} className={fieldCls} />
              <div className="flex gap-2 mt-2.5">
                <button type="button" className={primaryBtn} onClick={playDialogue}>تشغيل الحوار</button>
                <button type="button" className={ghostBtn} onClick={() => { stopSpeak(); setDialogueIdx(-1) }}>إيقاف</button>
              </div>
              <div className="mt-2.5 space-y-1">
                {dialogueText.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => {
                  const m = l.match(/^(المعلم|الطالب|الراوي|المعلمة)[:：]\s*(.*)$/)
                  const who = m ? m[1] : 'المقدم'; const txt = m ? m[2] : l
                  return <p key={i} className={`rounded-lg px-3 py-1.5 text-[12px] border ${dialogueIdx === i ? 'border-indigo-400/40 bg-indigo-500/10 text-white' : 'border-white/[0.06] text-slate-300'}`}><b className={who.includes('طالب') ? 'text-amber-200' : 'text-indigo-200'}>{who}:</b> {txt}</p>
                })}
              </div>
            </div>

            <div className="border-t border-white/[0.07] mt-5 pt-4">
              <p className="text-[12px] font-extrabold text-white mb-2">موسيقى خلفية ومؤثرات صوتية مولّدة</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ghostBtn} onClick={toggleMusic}>{musicOn ? 'إيقاف الموسيقى الهادئة' : 'تشغيل موسيقى هادئة'}</button>
                <button type="button" className={ghostBtn} onClick={() => playSfx('pop')}>طقطقة (Pop)</button>
                <button type="button" className={ghostBtn} onClick={() => playSfx('whoosh')}>مرور سريع (Whoosh)</button>
                <button type="button" className={ghostBtn} onClick={() => playSfx('chime')}>رنين نجاح (Chime)</button>
                <button type="button" className={ghostBtn} onClick={() => playSfx('beep')}>تنبيه (Beep)</button>
              </div>
              <p className="text-[10.5px] text-slate-500 mt-1.5">الموسيقى والمؤثرات تُشغَّل مباشرة في المتصفح أثناء المعاينة (Web Audio) ولا تُدمج في ملف الفيديو المصدَّر.</p>
            </div>
          </Card>
        </div>
      )}

      {tool === 'transform' && (
        <div className="space-y-4">
          <Card icon="Wand2" title="تحريك صورة أو رسمة نحو نقطة تختارها">
            <input type="file" accept="image/*" aria-label="اختر صورة أو رسمة لتحريكها" className="block w-full text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-indigo-100" onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) setDrawImgUrl(URL.createObjectURL(f))
            }} />
            {drawImgUrl && (
              <>
                <div className="relative mt-3 rounded-2xl border border-white/10 overflow-hidden cursor-crosshair" onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setMotionPt({ x: Math.round(((e.clientX - r.left) / r.width) * 100), y: Math.round(((e.clientY - r.top) / r.height) * 100) })
                }}>
                  <img src={drawImgUrl} alt="الصورة المراد تحريكها" className="w-full max-h-72 object-contain bg-black/40" />
                  <span className="absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-amber-300 bg-amber-400/30 text-[13px] font-black text-amber-100" style={{ left: `${motionPt.x}%`, top: `${motionPt.y}%` }}>◎</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">النقطة الذهبية ({motionPt.x}%، {motionPt.y}%) هي مركز الحركة — انقر أي مكان لتغييرها.</p>
                <canvas ref={drawCanvasRef} width={720} height={405} className="hidden" />
                <button type="button" className={`${primaryBtn} mt-2.5`} disabled={convertBusy === 'draw'} onClick={recordDrawing}>{convertBusy === 'draw' ? 'يُسجّل الآن…' : 'تسجيل حركة 5 ثوانٍ وتنزيل WebM'}</button>
              </>
            )}
            {!drawImgUrl && <p className="text-[12px] text-slate-400 mt-2">ارفع رسمة طالب أو صورة — ستتحرك كمشهد مقرب نحو النقطة التي تعيّنها.</p>}
          </Card>

          <Card icon="Film" title="مفتاح أخضر وتكبير فيديو (تسجيل فوري)">
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="text-[12px] font-extrabold text-white mb-2">إزالة خلفية خضراء (كروما)</p>
                <input type="file" accept="video/*" aria-label="فيديو بخلفية خضراء" className="block w-full text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-indigo-100" onChange={(e) => { const f = e.target.files?.[0]; if (f) setChromaUrl(URL.createObjectURL(f)) }} />
                <input type="file" accept="image/*" aria-label="صورة خلفية بديلة اختيارية" className="block w-full mt-2 text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-white/[0.06] file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-slate-200" onChange={(e) => { const f = e.target.files?.[0]; if (f) setChromaBg(URL.createObjectURL(f)) }} />
                <button type="button" className={`${primaryBtn} mt-2.5`} disabled={!chromaUrl || chromaBusyKey} onClick={() => recordVideoTransform(chromaUrl, (g, v, W, H) => drawChroma(g, v, W, H, chromaBg), 'فيديو-بلا-خلفية.webm')}>{convertBusy === 'فيديو-بلا-خلفية.webm' ? 'يعالج الآن…' : 'معالجة وتنزيل'}</button>
                <p className="text-[10.5px] text-slate-500 mt-1.5">يعمل بأفضل شكل مع خلفية خضراء صافية وإضاءة متساوية، ويُسجَّل بالزمن الحقيقي.</p>
              </div>
              <div>
                <p className="text-[12px] font-extrabold text-white mb-2">تكبير الفيديو (إعادة أخذ عينات ناعمة ×1.5 / ×2)</p>
                <input type="file" accept="video/*" aria-label="فيديو للتكبير" className="block w-full text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-indigo-100" onChange={(e) => { const f = e.target.files?.[0]; if (f) setUpscaleUrl(URL.createObjectURL(f)) }} />
                <div className="flex items-center gap-2 mt-2.5">
                  <select value={upscaleScale} onChange={(e) => setUpscaleScale(Number(e.target.value))} className="rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] text-slate-100 outline-none" aria-label="مقياس التكبير">
                    <option value={1.5}>×1.5</option><option value={2}>×2</option>
                  </select>
                  <button type="button" className={primaryBtn} disabled={!upscaleUrl || !!convertBusy} onClick={() => recordVideoTransform(upscaleUrl, (g, v, W, H) => { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(v, 0, 0, W, H) }, 'فيديو-مكبر.webm', upscaleScale)}>{convertBusy === 'فيديو-مكبر.webm' ? 'يعالج الآن…' : 'تكبير وتنزيل'}</button>
                </div>
                <p className="text-[10.5px] text-slate-500 mt-1.5">تكبير ناعم بالاستيفاء الثنائي الاتجاه — يحسّن السلاسة البصرية ولا يضيف تفاصيل جديدة حقيقية.</p>
              </div>
            </div>
          </Card>

          <Card icon="Mic" title="محاضرة صوتية إلى فيديو مصوّر">
            <div className="grid gap-2 sm:grid-cols-2">
              <input type="file" accept="audio/*" aria-label="ملف المحاضرة الصوتية" className="block w-full text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-indigo-100" onChange={(e) => { const f = e.target.files?.[0]; if (f) setLectureAudioUrl(URL.createObjectURL(f)) }} />
              <p className="text-[11px] text-slate-400 self-center">كل سطر في النص التالي يصبح مشهدًا مصورًا على الشاشة بالتساوي عبر زمن الصوت.</p>
            </div>
            <textarea value={lectureLines} onChange={(e) => setLectureLines(e.target.value)} rows={4} placeholder={'التمثيل الضوئي\nمدخلات العملية\nمخرجات العملية\nأهمية العملية للنبات'} className={`${fieldCls} mt-2`} aria-label="أسطر مشاهد المحاضرة" />
            <canvas ref={lectureCanvasRef} width={720} height={405} className="hidden" />
            {lectureAudioUrl && <audio ref={lectureAudioRef} src={lectureAudioUrl} controls className="w-full mt-2" />}
            <div className="flex flex-wrap gap-2 mt-2.5">
              <button type="button" className={ghostBtn} disabled={!lectureAudioUrl || !lectureLines.trim()} onClick={() => {
                const au = lectureAudioRef.current; const cv = lectureCanvasRef.current
                if (!au || !cv) return
                const lines = lectureLines.split('\n').map((l) => l.trim()).filter(Boolean)
                au.currentTime = 0; au.play().catch(() => {})
                const check = () => {
                  if (au.ended || au.paused) { setLectureIdx(-1); return }
                  const idx = Math.min(lines.length - 1, Math.floor((au.currentTime / (au.duration || 1)) * lines.length))
                  setLectureIdx(idx)
                  requestAnimationFrame(check)
                }
                check()
              }}>معاينة متزامنة</button>
              <button type="button" className={primaryBtn} disabled={!lectureAudioUrl || !lectureLines.trim() || !!convertBusy} onClick={recordLecture}>{convertBusy === 'lecture' ? 'يُسجّل المحاضرة…' : 'إنشاء فيديو المحاضرة وتنزيله'}</button>
            </div>
            {lectureIdx >= 0 && <p className="mt-2 text-[12px] font-bold text-indigo-200">المشهد الحالي: {lectureLines.split('\n').map((l) => l.trim()).filter(Boolean)[lectureIdx]}</p>}
            <p className="text-[10.5px] text-slate-500 mt-1.5">يُدمج الصوت فعليًا في ملف WebM الناتج مع نص كل مشهد على الشاشة.</p>
          </Card>
        </div>
      )}
    </div>
  )
}

const chromaBusyKey = false

function drawChroma(g, v, W, H, bgUrl) {
  const tmp = drawChroma._cv || (drawChroma._cv = document.createElement('canvas'))
  if (tmp.width !== v.videoWidth) { tmp.width = v.videoWidth || W; tmp.height = v.videoHeight || H }
  const tg = tmp.getContext('2d', { willReadFrequently: true })
  tg.drawImage(v, 0, 0, tmp.width, tmp.height)
  try {
    const img = tg.getImageData(0, 0, tmp.width, tmp.height)
    const d = img.data
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]; const gg = d[i + 1]; const b = d[i + 2]
      const greenness = gg - Math.max(r, b)
      if (gg > 90 && greenness > 42) d[i + 3] = 0
      else if (greenness > 18) d[i + 3] = Math.max(0, d[i + 3] - Math.round(greenness * 3))
    }
    tg.putImageData(img, 0, 0)
  } catch { /* CORS قد يمنع القراءة — نرسم الفيديو كما هو */ g.drawImage(v, 0, 0, W, H); return }
  if (bgUrl && drawChroma._bg?.src !== bgUrl) {
    const im = new Image(); im.src = bgUrl; drawChroma._bg = im
  }
  const bg = drawChroma._bg
  if (bg?.complete && bg.naturalWidth) g.drawImage(bg, 0, 0, W, H)
  else { const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, '#1e1b4b'); grad.addColorStop(1, '#0B101E'); g.fillStyle = grad; g.fillRect(0, 0, W, H) }
  g.drawImage(tmp, 0, 0, W, H)
}

async function askJson2(ask, user) {
  const raw = await ask('أنت واضع اختبارات محترف. أعد JSON فقط بصيغة {"questions":[{"q":"","options":["","","",""],"answerIndex":0,"explanation":""}]}', user)
  const sStr = String(raw || '')
  const s = sStr.indexOf('{'); const e = sStr.lastIndexOf('}')
  if (s < 0 || e <= s) throw new Error('لم يرجع النموذج JSON صالحًا')
  return JSON.parse(sStr.slice(s, e + 1))
}
