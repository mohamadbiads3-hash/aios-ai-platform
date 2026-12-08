/**
 * قسم التعليم مدمجًا في المحادثة بصمت —
 * كل أدوات التعليم تعمل من نص رسالة المستخدم داخل المحادثة الذكية:
 * اختبارات تفاعلية بالردود، بطاقات متباعدة، خطط مذاكرة، توليد فيديو،
 * تحريك صور، وغيرها — دون صفحة تعليم أو أزرار إضافية.
 * الدوال الحتمية محلية فورية، والباقي عبر نموذج المحادثة الحالي (deps.ask).
 */
import {
  fsrsSchedule, buildStudyPlan, clozeFromText, karnaughGrid, dictationDiff,
  generateCrossword, weaknessRadar,
} from './educationLab.js'
import { buildWanWorkflow, composeWanPrompt, findVideoOutput, wanViewUrl, WAN_MODEL, WAN_NEGATIVE } from './videoStudio.js'

const FSRS_KEY = 'aios_edu_fsrs_v1'
const QUIZ_KEY = 'aios_chat_quiz_v1'
const REVIEW_KEY = 'aios_chat_fsrs_review_v1'
const RACE_KEY = 'aios_chat_race_v1'
const GEO_KEY = 'aios_chat_geo_v1'
const DICT_KEY = 'aios_chat_dict_v1'
const STORY_KEY = 'aios_chat_story_v1'
const TIMER_KEY = 'aios_chat_timer_v1'
const ATTEMPTS_KEY = 'aios_chat_edu_attempts_v1'

const mem = new Map()
const store = {
  get(k, fb) {
    try {
      if (typeof localStorage !== 'undefined') {
        const v = localStorage.getItem(k)
        return v ? JSON.parse(v) : fb
      }
    } catch { /* ignore */ }
    return mem.has(k) ? mem.get(k) : fb
  },
  set(k, v) {
    mem.set(k, v)
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, JSON.stringify(v)) } catch { /* quota */ }
  },
  del(k) {
    mem.delete(k)
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(k) } catch { /* ignore */ }
  },
}

const normDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
const numsOf = (s) => [...String(s).matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
const afterColon = (s) => { const i = String(s).indexOf(':'); return i >= 0 ? String(s).slice(i + 1).trim() : '' }
const afterFirstLine = (s) => { const i = String(s).indexOf('\n'); return i >= 0 ? String(s).slice(i + 1).trim() : '' }
const stripWords = (s, words) => {
  let out = String(s || '')
  for (const w of words) out = out.split(w).join(' ')
  return out.replace(/\s+/g, ' ').trim()
}
const loadDeck = () => store.get(FSRS_KEY, [])
const saveDeck = (d) => store.set(FSRS_KEY, d)
const recordAttempts = (arr) => {
  if (!arr?.length) return
  const prev = store.get(ATTEMPTS_KEY, [])
  store.set(ATTEMPTS_KEY, [...prev, ...arr.map((a) => ({ ...a, at: Date.now() }))].slice(-500))
}
const clearPendings = (keep) => {
  for (const k of [QUIZ_KEY, REVIEW_KEY, RACE_KEY, GEO_KEY, DICT_KEY, STORY_KEY]) {
    if (keep !== k) store.del(k)
  }
}

const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ']
function formatQuizQuestion(pending) {
  const q = pending.questions[pending.idx]
  return `**السؤال ${pending.idx + 1} من ${pending.questions.length}** — ${pending.topic}\n\n${q.q}\n\n${q.options.map((o, i) => `${LETTERS[i]}. ${o}`).join('\n')}\n\n_أجب بحرف الإجابة (${LETTERS.slice(0, q.options.length).join('/')} — قل «أوقف الاختبار» للإنهاء._`
}
function finishQuiz(pending, finalScore) {
  store.del(QUIZ_KEY)
  recordAttempts(pending.results || [])
  return `### نتيجة الاختبار: ${finalScore} من ${pending.questions.length}\n\n${pending.results.map((r, i) => `${r.ok ? '✓' : '✗'} السؤال ${i + 1}${r.explanation ? ` — ${r.explanation}` : ''}`).join('\n')}\n\n_أُحفظت نتيجتك في دروس المحادثة — اسألني «ما دروسي؟» لعرض نقاط ضعفك._`
}

function genMathQuestions(count) {
  const rand = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1))
  const qs = []
  for (let i = 0; i < count; i += 1) {
    const kind = i % 5
    let q; let ans; let expl
    if (kind === 0) { const a = rand(12, 99); const b = rand(7, 89); q = `ما ناتج ${a} + ${b}؟`; ans = a + b; expl = `${a} + ${b} = ${ans}` }
    else if (kind === 1) { const a = rand(30, 120); const b = rand(5, a - 1); q = `ما ناتج ${a} − ${b}؟`; ans = a - b; expl = `${a} − ${b} = ${ans}` }
    else if (kind === 2) { const a = rand(3, 15); const b = rand(3, 15); q = `ما ناتج ${a} × ${b}؟`; ans = a * b; expl = `جدول الضرب: ${a} × ${b} = ${ans}` }
    else if (kind === 3) { const b = rand(3, 12); const ans0 = rand(3, 15); const a = b * ans0; q = `ما ناتج ${a} ÷ ${b}؟`; ans = ans0; expl = `${a} ÷ ${b} = ${ans}` }
    else { const w = rand(3, 12); const h = rand(2, 10); q = `مساحة مستطيل طوله ${w} سم وعرضه ${h} سم هي؟`; ans = w * h; expl = `المساحة = الطول × العرض = ${w} × ${h} = ${ans} سم²` }
    const distract = [...new Set([ans + 1, ans - 1, ans + 10, ans - 10, ans + 2].filter((n) => n !== ans))].slice(0, 3)
    const options = [...distract.map(String), String(ans)].sort(() => Math.random() - 0.5)
    qs.push({ q, options, answerIndex: options.indexOf(String(ans)), explanation: expl, topic: 'رياضيات' })
  }
  return qs
}

const GEO_QUIZ = [
  ['القاهرة', 'مصر'], ['الرياض', 'السعودية'], ['بغداد', 'العراق'], ['دمشق', 'سوريا'],
  ['بيروت', 'لبنان'], ['القدس', 'فلسطين'], ['عمّان', 'الأردن'], ['الجزائر', 'الجزائر'],
  ['الرباط', 'المغرب'], ['تونس', 'تونس'], ['طرابلس', 'ليبيا'], ['الخرطوم', 'السودان'],
  ['لندن', 'بريطانيا'], ['باريس', 'فرنسا'], ['برلين', 'ألمانيا'], ['مدريد', 'إسبانيا'],
  ['روما', 'إيطاليا'], ['موسكو', 'روسيا'], ['أنقرة', 'تركيا'], ['طهران', 'إيران'],
  ['بكين', 'الصين'], ['طوكيو', 'اليابان'], ['نيودلهي', 'الهند'], ['نيويورك', 'أمريكا'],
]

async function askJson(deps, system, user) {
  if (!deps.ask) return null
  const raw = await deps.ask(system, user)
  const sStr = String(raw || '')
  const s = sStr.indexOf('{'); const e = sStr.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try { return JSON.parse(sStr.slice(s, e + 1)) } catch { return null }
}

export async function generateWanFromChat(prompt, deps) {
  const comfyBase = String(deps.settings?.comfyHost || 'http://127.0.0.1:8188').replace(/\/+$/, '')
  const info = await fetch(`${comfyBase}/object_info/UNETLoader`)
  if (!info.ok) throw new Error(`ComfyUI غير متاح (${info.status})`)
  const j = await info.json()
  const list = j?.UNETLoader?.input?.required?.unet_name?.[0] || []
  if (!list.includes(WAN_MODEL)) throw new Error('نموذج Wan غير منزّل على ComfyUI — نزّل ملفات Wan على جهازك أولًا أو استخدم «حرّك صورة»')
  const workflow = buildWanWorkflow({
    prompt: composeWanPrompt(prompt, 'photo'), negative: WAN_NEGATIVE,
    width: 512, height: 288, frames: 49, fps: 16, steps: 12, cfg: 5,
    seed: Math.floor(Math.random() * 1000000000), filenamePrefix: 'aios/chat-video',
  })
  const pr = await fetch(`${comfyBase}/prompt`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: 'aios-chat-education' }),
  })
  if (!pr.ok) throw new Error(`رفض ComfyUI الطلب (${pr.status})`)
  const promptId = (await pr.json()).prompt_id
  const started = Date.now()
  while (Date.now() - started < 240000) {
    await new Promise((r) => setTimeout(r, 3000))
    const hr = await fetch(`${comfyBase}/history/${promptId}`).catch(() => null)
    if (!hr?.ok) continue
    const hj = await hr.json()
    const entry = hj[promptId]
    if (!entry) continue
    if (entry.status?.status_str === 'error') throw new Error('فشل التوليد داخل ComfyUI')
    const found = findVideoOutput(entry)
    if (found) {
      let url = wanViewUrl(comfyBase, found)
      if (deps.storage?.upload) {
        try {
          const resp = await fetch(url)
          const blob = await resp.blob()
          const uploaded = await deps.storage.upload(new File([blob], 'aios-video.webm', { type: blob.type || 'video/webm' }), 'aios-video.webm')
          if (uploaded?.url) url = uploaded.url
        } catch { /* يبقى رابط ComfyUI المحلي */ }
      }
      return url
    }
    if (entry.status?.status_str === 'success') break
  }
  throw new Error('انتهت مهلة انتظار توليد الفيديو (4 دقائق) — جرّب وصفًا أبسط أو دقة أقل')
}

async function animateImagesFromChat(attachments, caption, deps) {
  const imgsFiles = (attachments || []).filter((a) => a.kind === 'image').slice(0, 4)
  if (!imgsFiles.length) return null
  const loaded = []
  for (const att of imgsFiles) {
    const resp = await fetch(att.url)
    const blob = await resp.blob()
    const bmp = await createImageBitmap(blob).catch(() => null)
    if (bmp) loaded.push(bmp)
  }
  if (!loaded.length) throw new Error('تعذّر تحميل الصور المرفقة')
  const W = 1280; const H = 720
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  const stream = cv.captureStream(30)
  const mime = window.MediaRecorder?.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm'
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4000000 })
  const chunks = []
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
  const done = new Promise((res) => { rec.onstop = res })
  rec.start(200)
  const per = 3500
  const t0 = performance.now()
  await new Promise((resolve) => {
    const frame = (now) => {
      const el = now - t0
      const idx = Math.min(loaded.length - 1, Math.floor(el / per))
      const p = Math.min(1, (el - idx * per) / per)
      const img = loaded[idx]
      const scale = 1.08 + p * 0.45
      const cover = Math.max(W / img.width, H / img.height) * scale
      const dw = img.width * cover; const dh = img.height * cover
      const dirx = idx % 2 ? 1 : -1
      const dx = (W - dw) / 2 + dirx * p * 60
      const dy = (H - dh) / 2 - p * 30
      g.fillStyle = '#0B101E'; g.fillRect(0, 0, W, H)
      g.drawImage(img, dx, dy, dw, dh)
      if (caption) {
        g.font = '700 34px Tahoma, Arial'; g.textAlign = 'center'
        const label = caption.slice(0, 80)
        const tw = g.measureText(label).width
        g.fillStyle = 'rgba(0,0,0,.55)'
        g.beginPath(); g.roundRect(W / 2 - tw / 2 - 18, H - 74, tw + 36, 52, 14); g.fill()
        g.fillStyle = '#fff'; g.fillText(label, W / 2, H - 38)
      }
      if (el < loaded.length * per) requestAnimationFrame(frame); else resolve()
    }
    requestAnimationFrame(frame)
  })
  rec.stop()
  await done
  const blob = new Blob(chunks, { type: 'video/webm' })
  if (!deps.storage?.upload) throw new Error('رفع الفيديو للمحادثة يحتاج تسجيل الدخول — سجّل الدخول ثم أعد المحاولة')
  const uploaded = await deps.storage.upload(new File([blob], 'صور-متحركة.webm', { type: 'video/webm' }), 'صور-متحركة.webm')
  return uploaded?.url || null
}

export async function runEducationTool(rawText, deps = {}) {
  const text = String(rawText || '').trim()
  if (!text) return null
  const tn = normDigits(text)
  const low = tn.toLowerCase()

  // إلغاء الحالات الجارية
  if (/أوقف الاختبار|إنهاء الاختبار|أوقف التحدي/.test(text)) { store.del(QUIZ_KEY); return '⏹ تم إيقاف الاختبار الحالي.' }
  if (/أوقف السباق|إنهاء السباق/.test(text)) { store.del(RACE_KEY); return '⏹ تم إيقاف سباق الحساب.' }
  if (/أوقف (التسميع|الإملاء|القصة)|إنهاء (التسميع|الإملاء)/.test(text)) { store.del(DICT_KEY); store.del(STORY_KEY); return '⏹ تم إيقاف الجلسة الحالية.' }

  // المؤقت: استعلام المتبقي
  const timer = store.get(TIMER_KEY, null)
  if (timer && /(كم بقي|بقي كم|الوقت المتبقي|المتبقي)/.test(text)) {
    const left = Math.max(0, Math.round((timer.endsAt - Date.now()) / 1000))
    if (left <= 0) { store.del(TIMER_KEY); return `⏰ انتهى مؤقت «${timer.label}».` }
    return `⏱️ تبقّى على مؤقت «${timer.label}»: **${Math.floor(left / 60)} دقيقة و${left % 60} ثانية**.`
  }

  // إجابة اختبار جارٍ
  const pendingQuiz = store.get(QUIZ_KEY, null)
  if (pendingQuiz) {
    const m = text.trim().match(/^([أ-دABCD1-4])\s*[\.\)]?$/)
    if (m) {
      const rawCh = m[1]
      const chosen = /[1-4]/.test(rawCh) ? Number(rawCh) - 1 : 'أبجدABCD'.indexOf(rawCh) % 4
      if (chosen >= 0 && chosen < pendingQuiz.questions[pendingQuiz.idx].options.length) {
        const q = pendingQuiz.questions[pendingQuiz.idx]
        const ok = chosen === q.answerIndex
        pendingQuiz.results.push({ topic: q.topic || pendingQuiz.topic, ok, explanation: q.explanation || '' })
        if (ok) pendingQuiz.score += 1
        pendingQuiz.idx += 1
        const verdict = ok ? '✓ إجابة صحيحة!' : `✗ ليست صحيحة — الصواب: ${q.options[q.answerIndex]}${q.explanation ? ` (${q.explanation})` : ''}`
        if (pendingQuiz.idx >= pendingQuiz.questions.length) return `${verdict}\n\n${finishQuiz(pendingQuiz, pendingQuiz.score)}`
        store.set(QUIZ_KEY, pendingQuiz)
        return `${verdict}\n\n${formatQuizQuestion(pendingQuiz)}`
      }
    }
  }

  // إجابة سباق حساب جارٍ
  const pendingRace = store.get(RACE_KEY, null)
  if (pendingRace && /^-?\d+(?:\.\d+)?$/.test(text.trim())) {
    if (Date.now() > pendingRace.endsAt) {
      store.del(RACE_KEY)
      recordAttempts([{ topic: 'حساب ذهني', ok: pendingRace.lastOk === true }].filter(Boolean))
      return `⏱️ انتهى وقت السباق! نتيجتك: **${pendingRace.score}** إجابات صحيحة (أطول سلسلة: ${pendingRace.bestStreak}). قل «ابدأ سباق حساب» للمحاولة مجددًا.`
    }
    const val = Number(text.trim())
    const ok = val === pendingRace.current.ans
    pendingRace.lastOk = ok
    if (ok) { pendingRace.score += 1; pendingRace.streak += 1; pendingRace.bestStreak = Math.max(pendingRace.bestStreak, pendingRace.streak) }
    else pendingRace.streak = 0
    recordAttempts([{ topic: 'حساب ذهني', ok }])
    const correctAns = pendingRace.current.ans
    const qs = genMathQuestions(1)[0]
    const m2 = qs.q.match(/ما ناتج (.+)؟/)
    pendingRace.current = { text: m2 ? m2[1] : qs.q, ans: Number(qs.options[qs.answerIndex]) }
    store.set(RACE_KEY, pendingRace)
    return `${ok ? '✓ صح!' : `✗ خطأ — الجواب الصحيح ${correctAns}`} النقاط: ${pendingRace.score} · السلسلة: ${pendingRace.streak}\n\n**التالي:** ${pendingRace.current.text} = ؟`
  }

  // تقييم بطاقة جارٍ (مراجعة متباعدة)
  const pendingReview = store.get(REVIEW_KEY, null)
  if (pendingReview && /^(صح|صحيح|جيد|سهل|صعب|غلط|خطأ|نسيت)$/.test(text.trim())) {
    const word = text.trim()
    const grade = word === 'سهل' ? 3 : word === 'صعب' ? 1 : (word === 'غلط' || word === 'نسيت' || word === 'خطأ') ? 0 : 2
    const deck = loadDeck()
    const card = deck.find((c) => c.id === pendingReview.queue[pendingReview.idx])
    if (card) {
      const sched = fsrsSchedule(card, grade)
      saveDeck(deck.map((c) => (c.id === card.id ? { ...c, ...sched } : c)))
      recordAttempts([{ topic: 'بطاقات متباعدة', ok: grade >= 2 }])
    }
    pendingReview.idx += 1
    if (pendingReview.idx >= pendingReview.queue.length) {
      store.del(REVIEW_KEY)
      return `✓ انتهت جلسة المراجعة (${pendingReview.queue.length} بطاقة). الجدولة حدّثت مواعيد كل بطاقة حسب إجابتك.`
    }
    store.set(REVIEW_KEY, pendingReview)
    const nextCard = deck.find((c) => c.id === pendingReview.queue[pendingReview.idx])
    if (!nextCard) { store.del(REVIEW_KEY); return 'انتهت المراجعة.' }
    return `**بطاقة ${pendingReview.idx + 1} من ${pendingReview.queue.length}**\n\n${nextCard.front}\n\n_قل: صح / سهل / صعب / نسيت_`
  }

  // إجابة جغرافيا جارية
  const pendingGeo = store.get(GEO_KEY, null)
  if (pendingGeo && text.trim().length <= 40 && !/(اختبار|سباق|بطاقة|خطة|مؤقت)/.test(text)) {
    const norm = (s) => String(s || '').toLowerCase().replace(/ال/g, '').replace(/\s+/g, ' ').trim()
    const target = pendingGeo.items[pendingGeo.idx]
    const ok = norm(text).includes(norm(target.capital)) || norm(target.capital).includes(norm(text)) || norm(text).includes(norm(target.country))
    if (ok) pendingGeo.score += 1
    pendingGeo.tried += 1
    recordAttempts([{ topic: 'جغرافيا', ok }])
    const verdict = ok ? `✓ صح! عاصمة ${target.country} هي ${target.capital}.` : `✗ عاصمة ${target.country} هي ${target.capital}.`
    pendingGeo.idx += 1
    if (pendingGeo.idx >= pendingGeo.items.length) {
      store.del(GEO_KEY)
      return `${verdict}\n\n### نتيجة جغرافيا: ${pendingGeo.score} من ${pendingGeo.items.length}`
    }
    store.set(GEO_KEY, pendingGeo)
    return `${verdict}\n\n**السؤال ${pendingGeo.idx + 1} من ${pendingGeo.items.length}:** ما عاصمة ${pendingGeo.items[pendingGeo.idx].country}؟`
  }

  // اختيار قصة جارٍ
  const pendingStory = store.get(STORY_KEY, null)
  if (pendingStory) {
    const node = pendingStory.nodes.find((n) => n.id === pendingStory.currentId)
    const choices = node?.choices || []
    if (choices.length) {
      const num = Number(text.trim())
      const chosen = Number.isFinite(num) && num >= 1 && num <= choices.length
        ? choices[num - 1]
        : choices.find((c) => normDigits(String(c.label)).includes(normDigits(text.trim())) && text.trim().length >= 2)
      if (chosen) {
        const nextNode = pendingStory.nodes.find((n) => n.id === chosen.next)
        if (!nextNode) { store.del(STORY_KEY); return 'نهاية هذا المسار من القصة. قل «قصة تفاعلية عن ...» لقصة جديدة.' }
        pendingStory.currentId = nextNode.id
        store.set(STORY_KEY, pendingStory)
        const ch = (nextNode.choices || []).map((c, i) => `${i + 1}. ${c.label}`).join('\n')
        return `${nextNode.text}${ch ? `\n\nاختر برقم:\n${ch}` : '\n\n_نهاية القصة — قل «من البداية» ... أو اطلب قصة جديدة._'}`
      }
    }
  }

  // إجابة إملاء جارية
  const pendingDict = store.get(DICT_KEY, null)
  if (pendingDict && text.trim().split(/\s+/).filter(Boolean).length >= 3 && !/(اختبار|بطاقة|خطة|فيديو)/.test(text)) {
    store.del(DICT_KEY)
    const r = dictationDiff(pendingDict.sentence, text)
    recordAttempts([{ topic: 'إملاء', ok: r.percent >= 80 }])
    return `### نتيجة الإملاء: ${r.percent}% (${r.correct}/${r.total} كلمات صحيحة)\n\nالجملة الصحيحة: «${pendingDict.sentence}»\n\n${r.words.map((w) => w.status === 'ok' ? w.word : w.status === 'missing' ? `~~${w.word}~~` : `${w.word} (${w.typed || ''})`).join(' ')}`
  }

  // ── أدوات حتمية ──

  // خطة مذاكرة عكسية
  if (/خطة (مذاكرة|دراسة|مراجعة)|study plan/i.test(text)) {
    const dateMatch = tn.match(/(\d{4}-\d{2}-\d{2})/)
    const daysMatch = tn.match(/بعد\s*(\d+)\s*يوم/)
    let examISO = dateMatch?.[1]
    if (!examISO && daysMatch) {
      const d = new Date(Date.now() + Number(daysMatch[1]) * 86400000)
      examISO = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    let topicsPart = afterColon(text)
    if (!topicsPart && text.includes('\n')) topicsPart = afterFirstLine(text)
    if (!topicsPart) topicsPart = stripWords(text, ['خطة مذاكرة', 'خطة دراسة', 'خطة مراجعة', 'study plan', 'للامتحان', 'للاختبار'])
    const topics = topicsPart.split(/[,،\n]/).map((s) => s.trim()).filter(Boolean)
    if (!topics.length) return 'اكتب مواضيع الخطة بعد «:» مفصولة بفواصل، وتاريخ الامتحان إن أردته مثل: خطة مذاكرة حتى 2026-02-01: الخلية، الوراثة، الديناميكا'
    const plan = buildStudyPlan({ examISO, topics })
    const shown = plan.days.slice(0, 14)
    return `### 🗓️ خطة المذاكرة حتى ${plan.examDate} (${plan.totalDays} يومًا)\n\n${shown.map((d) => `- **${d.date}:** ${d.items.map((it) => `${it.kind}: ${it.topic} (${it.minutes}د)`).join(' · ')}`).join('\n')}${plan.days.length > 14 ? `\n\n…و${plan.days.length - 14} أيام أخرى في الخطة (راجعني لعرضها)` : ''}`
  }

  // Cloze
  if (/فراغات|cloze|أكمل الفراغات|املأ الفراغات/i.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text)
    if (payload.length < 40) return null
    const c = clozeFromText(payload, 6)
    if (!c.answers.length) return 'النص قصير أو كلماته قصيرة جدًا لتوليد فراغات — الصق فقرة أطول.'
    return `### ✏️ أكمل الفراغات\n\n${c.text}\n\n**الأجوبة:** ${c.answers.map((a) => `${a.blank}. ${a.word}`).join(' · ')}`
  }

  // كارنوف
  if (/كارنوف|karnaugh/i.test(text)) {
    try {
      const varsMatch = tn.match(/(\d+)\s*متغير/)
      const vars = varsMatch ? Number(varsMatch[1]) : 3
      let rest = tn
      if (varsMatch) rest = tn.replace(varsMatch[0], ' ')
      const minterms = numsOf(afterColon(rest) || rest).filter((n) => n >= 0 && n < 2 ** vars)
      const g = karnaughGrid(vars, minterms)
      const header = `| ${g.rowVars.join('')}\\${g.colVars.join('')} | ${g.cols.map((c) => c.bits).join(' | ')} |`
      const rows = g.rows.map((r, ri) => `| ${r.bits} | ${g.cells[ri].join(' | ')} |`)
      return `### 🔲 جدول كارنوف (${vars} متغيرات — المينترمز: ${minterms.join(', ') || 'لا شيء'})\n\n${header}\n|---|${g.cols.map(() => '---|').join('')}\n${rows.join('\n')}`
    } catch (e) { return `⚠️ تعذّر بناء الجدول: ${e?.message || 'خطأ'}` }
  }

  // فيزياء مقذوفات
  if (/مقذوف|زاوية.*سرعة|سرعة.*زاوية|projectile/i.test(text)) {
    const speedM = tn.match(/سرعة[^\d]{0,10}(\d+(?:\.\d+)?)/i) || tn.match(/(\d+(?:\.\d+)?)\s*(?:م\/ث|m\/s)/i)
    const angleM = tn.match(/زاوية[^\d]{0,10}(\d+(?:\.\d+)?)/i) || tn.match(/(\d+(?:\.\d+)?)\s*درجة/)
    const gM = tn.match(/جاذبية[^\d]{0,10}(\d+(?:\.\d+)?)/i)
    const v = speedM ? Number(speedM[1]) : numsOf(tn)[0]
    const ang = angleM ? Number(angleM[1]) : numsOf(tn)[1]
    const grav = gM ? Number(gM[1]) : 9.8
    if (!v || !ang) return 'اكتب السرعة والزاوية مثل: مقذوف سرعة 22 زاوية 45 على الأرض'
    const rad = (ang * Math.PI) / 180
    const range = (v * v * Math.sin(2 * rad)) / grav
    const maxH = ((v * Math.sin(rad)) ** 2) / (2 * grav)
    const flight = (2 * v * Math.sin(rad)) / grav
    return `### 🚀 مقذوف: سرعة ${v} م/ث بزاوية ${ang}° (جاذبية ${grav})\n\n- **المدى:** ${range.toFixed(1)} متر\n- **أقصى ارتفاع:** ${maxH.toFixed(1)} متر\n- **زمن الطيران:** ${flight.toFixed(1)} ثانية\n\n_المعادلات: المدى = v²·sin(2θ)/g · الارتفاع الأقصى = (v·sinθ)²/2g_`
  }

  // رسم دالة نصي
  if (/(ارسم|plot).*(دالة|منحنى|داله)|رسم بياني لدالة/i.test(text)) {
    try {
      let expr = afterColon(text) || stripWords(text, ['ارسم', 'الدالة', 'منحنى', 'الداله', 'plot', 'رسم بياني لدالة'])
      expr = expr.replace(/\^/g, '**').trim()
      if (!/^[0-9x\.\+\-\*\/\(\)\s\%a-zA-Z]+$/.test(expr) || !expr.includes('x')) throw new Error('اكتب دالة معرفة بـ x مثل: ارسم الدالة: sin(x)*x')
      const fn = new Function('x', 'Math', `"use strict"; return (${expr})`) // eslint-disable-line no-new-func
      const W = 64; const H = 16
      const samples = []
      for (let px = 0; px < W; px += 1) {
        const x = (px / (W - 1)) * 20 - 10
        let y = null
        try { const v = fn(x, Math); if (Number.isFinite(v)) y = v } catch { /* ignore */ }
        samples.push(y)
      }
      const finite = samples.filter((v) => v != null && Math.abs(v) < 1e6)
      if (!finite.length) throw new Error('الدالة لا تُعرَّف في المجال -10..10')
      const yMin = Math.min(...finite); const yMax = Math.max(...finite)
      const span = Math.max(0.001, yMax - yMin)
      const rows = []
      for (let r = 0; r < H; r += 1) {
        let line = ''
        for (let px = 0; px < W; px += 1) {
          const y = samples[px]
          if (y == null) { line += ' '; continue }
          const rowOf = Math.round((1 - (y - yMin) / span) * (H - 1))
          line += rowOf === r ? '*' : (r === Math.round((1 - (0 - yMin) / span) * (H - 1)) && yMin < 0 && yMax > 0 ? '─' : ' ')
        }
        rows.push(line.replace(/\s+$/, ''))
      }
      return `### 📈 الدالة: ${expr}\n\n\`\`\`\n${rows.join('\n')}\n\`\`\`\n\n_المجال الأفقي من -10 إلى 10._`
    } catch (e) { return `⚠️ تعذّر رسم الدالة: ${e?.message || 'خطأ'}` }
  }

  // كلمات متقاطعة (حل جاهز للدراسة)
  if (/كلمات متقاطعة|crossword/i.test(text)) {
    try {
      const payload = afterColon(text) || afterFirstLine(text)
      const words = payload.split('\n').map((l) => { const [w, c] = l.split(/[:：=]/); return { word: (w || '').trim(), clue: (c || '').trim() } }).filter((w) => w.word.length >= 3)
      if (words.length < 2) return 'اكتب كلمتين على الأقل بصيغة: كلمة: تعريف — كل سطر كلمة، مثل:\nخطة: برنامج منظم\nجدول: قائمة منظمة'
      const cw = generateCrossword(words)
      const minX = Math.min(...cw.cells.map((c) => c.x)); const minY = Math.min(...cw.cells.map((c) => c.y))
      const maxX = Math.max(...cw.cells.map((c) => c.x)); const maxY = Math.max(...cw.cells.map((c) => c.y))
      const map = new Map(cw.cells.map((c) => [`${c.x},${c.y}`, c.ch]))
      const rows = []
      for (let y = minY; y <= maxY; y += 1) {
        let line = ''
        for (let x = minX; x <= maxX; x += 1) line += map.get(`${x},${y}`) ? `${map.get(`${x},${y}`)} ` : '■ '
        rows.push(line.trim())
      }
      const clues = cw.placed.filter((p) => !p.unplaced).map((p, i) => `${i + 1}. ${p.clue || p.word} (${p.word.length})`).join('\n')
      return `### 🔤 كلمات متقاطعة محلولة\n\n\`\`\`\n${rows.join('\n')}\n\`\`\`\n\n**التعاريف:**\n${clues}${cw.placed.some((p) => p.unplaced) ? `\n\n_كلمات لم توضع لتقاطعها: ${cw.placed.filter((p) => p.unplaced).map((p) => p.word).join('، ')}_` : ''}`
    } catch (e) { return `⚠️ تعذّرت الشبكة: ${e?.message || 'خطأ'}` }
  }

  // مخطط أعمدة نصي من أزواج
  if (/(مخطط|أعمدة|chart|اعمدة)/i.test(text)) {
    const pairs = [...tn.matchAll(/([^=:,،\n]{1,24}?)\s*=\s*(-?\d+(?:\.\d+)?)/g)].map((m) => ({ label: m[1].trim(), value: Number(m[2]) })).filter((p) => p.label && Number.isFinite(p.value))
    if (pairs.length >= 2) {
      const max = Math.max(...pairs.map((p) => Math.abs(p.value)), 1)
      const lines = pairs.map((p) => {
        const len = Math.max(1, Math.round((Math.abs(p.value) / max) * 28))
        return `${p.label.padEnd(10)} ${p.value < 0 ? '◀' : ''}${'█'.repeat(len)} ${p.value}`
      })
      return `### 📊 المخطط\n\n\`\`\`\n${lines.join('\n')}\n\`\`\``
    }
  }

  // بطاقات متباعدة: إضافة ومراجعة
  if (/(أضف|اضف|احفظ)\s+(بطاقة|بطاقه|بطاقات)/i.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text)
    const sepIdx = payload.indexOf('|') >= 0 ? payload.indexOf('|') : payload.indexOf('=')
    const front = sepIdx >= 0 ? payload.slice(0, sepIdx).trim() : payload.trim()
    const back = sepIdx >= 0 ? payload.slice(sepIdx + 1).trim() : ''
    if (!front || !back) return 'صيغة الإضافة: أضف بطاقة: السؤال | الجواب'
    const deck = loadDeck()
    deck.push({ id: `${Date.now()}`, front, back, ease: 2.5, interval: 0, reps: 0, due: Date.now() })
    saveDeck(deck)
    return `✓ أُضيفت البطاقة إلى مراجعتك المتباعدة (${deck.length} بطاقة في المجموع). قل «راجع بطاقاتي» لمراجعة المستحق.`
  }
  if (/(راجع|مراجعة).*(بطاق|بطاقتي)|بطاقاتي المستحقة|ابدأ المراجعة/i.test(text)) {
    const deck = loadDeck()
    const due = deck.filter((c) => !c.due || c.due <= Date.now())
    if (!deck.length) return 'لا بطاقات بعد — أضف أول بطاقة: أضف بطاقة: السؤال | الجواب'
    if (!due.length) return `لا بطاقات مستحقة الآن (لديك ${deck.length} بطاقة مجدولة لاحقًا).`
    clearPendings(REVIEW_KEY)
    store.set(REVIEW_KEY, { queue: due.map((c) => c.id), idx: 0 })
    return `**مراجعة متباعدة — بطاقة 1 من ${due.length}**\n\n${due[0].front}\n\n_أجب بنفسك ثم قل: صح / سهل / صعب / نسيت_`
  }

  // سباق حساب
  if (/(ابدأ|بدء|شغّل|لعبة).*(سباق|سرعة)|سباق حساب|تحدي حساب/i.test(text)) {
    clearPendings(RACE_KEY)
    const qs = genMathQuestions(1)[0]
    const m2 = qs.q.match(/ما ناتج (.+)؟/)
    store.set(RACE_KEY, { score: 0, streak: 0, bestStreak: 0, endsAt: Date.now() + 60000, current: { text: m2 ? m2[1] : qs.q, ans: Number(qs.options[qs.answerIndex]) }, prevAns: null })
    return `🏁 **سباق الحساب الذهني** — 60 ثانية!\n\n${m2 ? m2[1] : qs.q} = ؟\n\n_اكتب الجواب رقمًا وأرسله._`
  }

  // اختبار جغرافيا
  if (/(اختبرني|اختبار|تحدي|لعبة).*(عواصم|جغرافيا|خريطة)|لعبة العواصم/i.test(text)) {
    clearPendings(GEO_KEY)
    const items = [...GEO_QUIZ].sort(() => Math.random() - 0.5).slice(0, 5).map(([capital, country]) => ({ capital, country }))
    store.set(GEO_KEY, { items, idx: 0, score: 0, tried: 0 })
    return `🌍 **تحدي العواصم** — 5 أسئلة\n\n**السؤال 1 من 5:** ما عاصمة ${items[0].country}؟`
  }

  // إملاء
  if (/إملاء|املِ|امل علي|dictation/i.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text)
    const sentences = payload.split(/(?<=[.!?؟])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 4)
    const sentence = sentences[0] || 'العلم في الصغر كالنقش على الحجر ومن جد وجد'
    clearPendings(DICT_KEY)
    store.set(DICT_KEY, { sentence })
    return `🎧 **تدريب إملاء جاهز**\n\nالجملة: «${sentence}»\n\n_استمع لقراءتها بزر الصوت أعلى الرسالة على مهل، ثم اكتبها هنا من ذاكرتك دون النظر._`
  }

  // مؤقت تركيز
  if (/(مؤقت|timer|ركّز|تركيز)/i.test(text)) {
    const hours = tn.match(/(\d+(?:\.\d+)?)\s*(?:ساعة|ساعات|h)\b/i)
    const mins = tn.match(/(\d+(?:\.\d+)?)\s*(?:دقيقة|دقائق|د)\b/i) || tn.match(/(?:مؤقت|ركز|تركيز)\s*(\d+)/)
    const totalSec = hours ? Number(hours[1]) * 3600 : mins ? Number(mins[1]) * 60 : 25 * 60
    store.set(TIMER_KEY, { endsAt: Date.now() + totalSec * 1000, label: /تركيز|ركز/.test(text) ? 'تركيز' : 'مؤقت' })
    const disp = hours ? `${hours[1]} ساعة` : `${Math.round(totalSec / 60)} دقيقة`
    return `⏱️ بدأ مؤقت ${disp} — اسألني «كم بقي؟» لاحقًا لمعرفة المتبقي.`
  }

  // دروسي وتقرير نقاط الضعف
  if (/دروسي|نقاط ضعفي|أخطائي|تقرير تقدمي|ماذا تعلمت/.test(text)) {
    const attempts = store.get(ATTEMPTS_KEY, [])
    if (!attempts.length) return 'لا محاولات مسجلة بعد في المحادثة — ابدأ اختبارًا («أنشئ اختبار فيزياء 5 أسئلة») أو سباق حساب وستُبنى خريطة ضعفك تلقائيًا هنا.'
    const radar = weaknessRadar(attempts)
    return `### 📊 ملخص تقدمك في المحادثة\n\n${radar.map((r) => `- **${r.topic}:** ${r.correct}/${r.total} صح (${r.accuracy}%)`).join('\n')}\n\n_أضعفfirst المواضيع أولًا — ركّز مراجعتك عليها._`.replace('أضعفfirst', 'أضعف')
  }

  // صورة مرفقة: أسئلة أو تصحيح
  const imageAtt = (deps.attachments || []).find((a) => a.kind === 'image')
  if (imageAtt && /(أسئلة|صحح|حلّل|حلل|اشرح|ماذا في|محتوى).*(صورة|الصورة|هذه|ورقة|إجابة|حل)/i.test(text)) {
    try {
      const blob = await (await fetch(imageAtt.url)).blob()
      const b64 = await new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result || '').split(',')[1] || '')
        r.onerror = reject
        r.readAsDataURL(blob)
      })
      if (!deps.askVision) return 'تحليل الصور غير متاح حاليًا.'
      const out = await deps.askVision(text, b64)
      return out ? String(out) : null
    } catch (e) {
      return `⚠️ تعذّر تحليل الصورة: ${e?.message || 'خطأ'}`
    }
  }

  // تحريك صور مرفقة إلى فيديو
  if (/(حرّك|حرك|تحريك).*(صور|صورة)|حوّل.*(صور|صورة).*فيديو|animate/i.test(text) && imageAtt) {
    try {
      const caption = afterColon(text) || ''
      const url = await animateImagesFromChat(deps.attachments, caption, deps)
      if (url) return `### 🎬 فيديو متحرك من صورك\n\n[مشاهدة وتحميل الفيديو](${url})\n\n${url}`
      return 'تعذّر رفع الفيديو — سجّل الدخول ثم أعد المحاولة.'
    } catch (e) {
      return `⚠️ تعذّر تحريك الصور: ${e?.message || 'خطأ'}`
    }
  }

  // توليد فيديو Wan من المحادثة
  if (/(ولّد|أنشئ|اصنع|اعمل).*(فيديو|مقطع)|فيديو.*(أنمي|متحرك|سينمائي)/i.test(text) && !/اختبار|أسئلة/.test(text)) {
    const prompt = afterColon(text) || stripWords(text, ['ولّد', 'أنشئ', 'اصنع', 'اعمل', 'فيديو', 'مقطع', 'متحرك', 'أنمي', 'سينمائي', 'لي'])
    if (!prompt) return 'اكتب وصف الفيديو بعد «:» مثل: ولّد فيديو: قطة تلعب بكرة خيوط في حديقة مشمسة'
    try {
      const url = await generateWanFromChat(prompt, deps)
      return `### 🎬 فيديو مولّد (Wan على جهازك)\n\n[مشاهدة وتحميل الفيديو](${url})\n${url}\n\n_وُلّد محليًا بنموذج Wan على كرت الشاشة عبر ComfyUI._`
    } catch (e) {
      return `⚠️ تعذّر توليد الفيديو: ${e?.message || 'خطأ'}`
    }
  }

  // ── نوايا نموذجية منظمة ──
  const askJsonDep = async (system, user) => {
    if (!deps.ask) return null
    try { return await askJson({ ask: deps.ask }, system, user) } catch { return null }
  }

  // اختبار (تشخيصي/وزاري/صح وخطأ/حساب)
  if (/(اختبار|امتحان|أسئلة|اسئلة)/.test(text) && /(أنشئ|ولّد|اعمل|جهز|ابدأ|اختبرني|اختبر)/.test(text)) {
    const count = Math.max(3, Math.min(20, Number(tn.match(/(\d+)\s*(سؤال|أسئلة|اسئلة)/)?.[1]) || 5))
    let topic = afterColon(text)
    if (!topic) topic = stripWords(text, ['أنشئ', 'ولّد', 'اعمل', 'جهز', 'ابدأ', 'اختبرني', 'في', 'عن', 'اختبار', 'امتحان', 'أسئلة', 'اسئلة', String(count)])
    if (!topic) topic = 'موضوع عام'
    const isMath = /رياضيات|حساب|هندسة|جبر|math/i.test(text)
    const isTf = /صح وخطأ|صواب وخطأ|true|false/i.test(text)
    clearPendings(QUIZ_KEY)
    if (isMath && !isTf) {
      const questions = genMathQuestions(count)
      const pending = { questions, idx: 0, score: 0, topic, results: [] }
      store.set(QUIZ_KEY, pending)
      return `### 📝 اختبار رياضيات: ${topic}\n\n${formatQuizQuestion(pending)}`
    }
    const modeLine = /تشخيص/.test(text) ? 'اختبار تشخيصي يكشف الفجوات بأسئلة تأسيسية متدرجة.'
      : /وزاري|امتحان رسمي/.test(text) ? 'أسئلة على نمط امتحانات وزارية رسمية بصياغة رسمية.'
        : isTf ? 'كل الأسئلة صح وخطأ بخيارين [صح، خطأ].' : 'أسئلة شاملة متدرجة الصعوبة.'
    const data = await askJsonDep(
      'أنت واضع اختبارات محترف. أعد JSON فقط {"questions":[{"q":"","options":["","","",""],"answerIndex":0,"explanation":"","topic":""}]} دون أي نص حوله.',
      `${modeLine}\nالموضوع: ${topic}\nعدد الأسئلة: ${count}`,
    )
    if (!data?.questions?.length) return null
    const questions = data.questions.filter((q) => q.q && Array.isArray(q.options) && q.options.length >= 2).map((q) => ({
      q: String(q.q), options: q.options.map(String),
      answerIndex: Math.min(Math.max(0, Number(q.answerIndex) || 0), q.options.length - 1),
      explanation: String(q.explanation || ''), topic: String(q.topic || topic),
    }))
    if (!questions.length) return null
    const pending = { questions, idx: 0, score: 0, topic, results: [] }
    store.set(QUIZ_KEY, pending)
    return `### 📝 اختبار: ${topic}\n\n${formatQuizQuestion(pending)}`
  }

  // تلخيص نص ملصق
  if (/(لخّص|لخص|تلخيص|ملخص)/.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text)
    if (payload.length >= 40 && deps.ask) {
      try {
        const out = await deps.ask('لخّص النص التالي بعناوين ونقاط مركزة واضحة بالعربية.', payload.slice(0, 12000))
        if (out) return `### 📄 ملخص\n\n${out}`
      } catch { /* fallback للنموذج الرئيسي */ }
    }
    return null
  }

  // شرائح كخطوط عريضة في المحادثة
  if (/شرائح|slides|عرض تقديمي|بوربوينت/i.test(text)) {
    const topic = afterColon(text) || stripWords(text, ['اعمل', 'أنشئ', 'ولّد', 'شرائح', 'عرض تقديمي', 'بوربوينت', 'عن', 'حول'])
    const data = await askJsonDep('أنت مصمم عروض تعليمية. أعد JSON فقط {"title":"","slides":[{"title":"","bullets":["..."]}]}', `خطط عرضًا من 6 شرائح عن: ${topic || 'موضوع عام'}`)
    if (!data?.slides?.length) return null
    return `### 🎞️ ${data.title || topic}\n\n${data.slides.map((s, i) => `**${i + 1}. ${s.title}**\n${(s.bullets || []).map((b) => `- ${b}`).join('\n')}`).join('\n\n')}`
  }

  // خريطة ذهنية نصية
  if (/خريطة ذهنية|mind ?map/i.test(text)) {
    const topic = afterColon(text) || stripWords(text, ['ارسم', 'اعمل', 'أنشئ', 'خريطة ذهنية', 'mindmap', 'عن', 'حول'])
    const data = await askJsonDep('أنت رسام خرائط مفاهيم. أعد JSON فقط {"center":"","branches":[{"title":"","children":["..."]}]}', `ابنِ خريطة ذهنية حول: ${topic || 'موضوع عام'}`)
    if (!data?.branches?.length) return null
    return `### 🧠 خريطة ذهنية: ${data.center}\n\n${data.branches.map((b) => `- **${b.title}**\n${(b.children || []).map((c) => `  - ${c}`).join('\n')}`).join('\n')}`
  }

  // خط زمني
  if (/خط زمني|timeline/i.test(text)) {
    const topic = afterColon(text) || stripWords(text, ['اعمل', 'أنشئ', 'خط زمني', 'timeline', 'عن', 'حول'])
    const data = await askJsonDep('أنت مؤرخ. أعد JSON فقط {"events":[{"year":1969,"label":"","desc":""}]} أحداث مرتبة زمنيًا.', `ابنِ خطًا زمنيًا عن: ${topic || 'موضوع عام'}`)
    if (!data?.events?.length) return null
    const evs = data.events.filter((e) => Number.isFinite(Number(e.year))).sort((a, b) => Number(a.year) - Number(b.year))
    if (!evs.length) return null
    return `### 🕰️ خط زمني: ${topic || ''}\n\n${evs.map((e) => `- **${e.year}** — ${e.label}${e.desc ? `: ${e.desc}` : ''}`).join('\n')}`
  }

  // مقارنة مفهومين
  const cmpMatch = text.match(/قارن بين\s+(.+?)\s+و\s+(.+?)(?:\s+في\s+|\s*$)/)
  if (cmpMatch && deps.ask) {
    try {
      const out = await deps.ask(`قارن بين «${cmpMatch[1]}» و«${cmpMatch[2]}» في جدول Markdown بصف أول وجه المقارنة وعمودان للمفهومين. أعد الجدول فقط.`, 'قارن بينهما الآن')
      if (out) return `### ⚖️ مقارنة\n\n${out}`
    } catch { /* fallback */ }
    return null
  }

  // قاموس مصطلحات
  if (/قاموس|مصطلحات|عرّف المصطلحات/i.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text)
    if (payload.length < 40) return null
    const data = await askJsonDep('أنت خبير مصطلحات. أعد JSON فقط {"terms":[{"term":"","definition":""}]} بأهم مصطلحات النص.', `استخرج مصطلحات هذا النص:\n\n${payload.slice(0, 10000)}`)
    if (!data?.terms?.length) return null
    return `### 📖 مصطلحات النص\n\n${data.terms.map((t) => `- **${t.term}**: ${t.definition}`).join('\n')}`
  }

  // بودكاست (نص حواري يُقرأ بزر الصوت)
  if (/بودكاست|حوار.*(معلم|طالب).*(درس|تعليم)/i.test(text)) {
    const topic = afterColon(text) || stripWords(text, ['اعمل', 'أنشئ', 'بودكاست', 'عن', 'حول'])
    const data = await askJsonDep('أنت كاتب بودكاست تعليمي. أعد JSON فقط {"lines":[{"speaker":"المعلم","text":"..."},{"speaker":"الطالب","text":"..."}]} حوارًا من 8 أسطر.', `اكتب حوار بودكاست تعليميًا حول: ${topic || 'موضوع عام'}`)
    if (!data?.lines?.length) return null
    return `### 🎙️ بودكاست: ${topic || ''}\n\n${data.lines.map((l) => `**${l.speaker}:** ${l.text}`).join('\n\n')}\n\n_اضغط زر القراءة الصوتية أعلى هذه الرسالة لسماع النص كاملًا بصوت واحد._`
  }

  // قصة تفاعلية جارية/بدء
  if (/قصة تفاعلية|قصة.*(اختيارات|اختر)|story/i.test(text)) {
    const topic = afterColon(text) || stripWords(text, ['اعمل', 'أنشئ', 'اكتب', 'قصة تفاعلية', 'قصة', 'عن', 'حول'])
    const data = await askJsonDep('أنت كاتب قصص تفاعلية تعليمية. أعد JSON فقط {"start":"n1","nodes":[{"id":"n1","text":"...","choices":[{"label":"...","next":"n2"}]}]} قصة من 5 عقد.', `اكتب قصة تفاعلية تعليمية عن: ${topic || 'الفضول العلمي'}`)
    if (!data?.nodes?.length) return null
    const startNode = data.nodes.find((n) => n.id === data.start) || data.nodes[0]
    clearPendings(STORY_KEY)
    store.set(STORY_KEY, { nodes: data.nodes, currentId: startNode.id })
    const ch = (startNode.choices || []).map((c, i) => `${i + 1}. ${c.label}`).join('\n')
    return `### 📖 قصة تفاعلية\n\n${startNode.text}${ch ? `\n\nاختر برقم:\n${ch}` : ''}`
  }

  // قيّم فهمي / دقّق الحل
  if (/(قيّم فهمي|قيّم شرحي|صحح فهمي|اشرح لك)/.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text) || text
    if (!deps.ask) return null
    try {
      const out = await deps.ask('أنت معلم صبور. الطالب شرح لك الموضوع التالي بنفسه. قيّم فهمه: ما الصحيح؟ ما الناقص أو الخاطئ؟ ثم اسأله سؤال تحقق واحدًا. كن مشجعًا ومختصرًا.', payload)
      return out ? `### 🧑‍🏫 تقييم فهمك\n\n${out}` : null
    } catch { return null }
  }
  if (/(دقق|راجع)\s+(خطوات|حلي|الحل|خطوات الحل)/.test(text)) {
    const payload = afterColon(text) || afterFirstLine(text) || text
    if (!deps.ask) return null
    try {
      const out = await deps.ask('أنت مصحح خطوات حل. افحص كل خطوة في الحل التالي: حدّد الخطوة الخاطئة الأولى إن وجدت واشرح الصواب، ثم الحكم النهائي باختصار.', payload)
      return out ? `### 🔎 تدقيق الخطوات\n\n${out}` : null
    } catch { return null }
  }

  // ورقة مراجعة صفحة واحدة
  if (/ورقة مراجعة|ملخص صفحة واحدة|cheat sheet/i.test(text)) {
    const topic = afterColon(text) || stripWords(text, ['اعمل', 'أنشئ', 'ورقة مراجعة', 'ملخص صفحة واحدة', 'cheat sheet', 'عن', 'حول'])
    if (!deps.ask) return null
    try {
      const out = await deps.ask('لخّص الموضوع التالي في ورقة مراجعة واحدة مركزة: عناوين قصيرة ونقاط مكثفة وقوانين مهمة فقط بصيغة Markdown دون مقدمات.', topic || 'موضوع عام')
      return out ? `### 📄 ورقة المراجعة\n\n${out}` : null
    } catch { return null }
  }

  // شهادة نصية
  if (/شهادة/.test(text) && /(أنشئ|اصنع|اعمل|ولّد|اكتب)/.test(text)) {
    const nameMatch = text.match(/(?:باسم|لـ|للطالب(?:ة)?)\s*([^،\n]+?)(?=\s+في\s+|،|$)/)
    const courseMatch = text.match(/(?:في|لدورة|دورة)\s*([^،\n]+)/)
    const name = (nameMatch?.[1] || 'الطالب').trim()
    const course = (courseMatch?.[1] || 'دورة تعليمية').trim()
    const record = { topic: 'شهادة', ok: true }
    recordAttempts([record])
    return `### 🏆 شهادة إتمام\n\n\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u034f\n\n**شهادة إتمام**\n\nتشهد منصة AIOS بأن\n\n## ${name}\n\nقد أتمّ بنجاح مسار: **${course}**\n\nAI Operating System • ${new Date().toLocaleDateString('ar-EG-u-nu-latn')}`
  }

  return null
}
