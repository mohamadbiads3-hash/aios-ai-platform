import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../components/Icon'
import Markdown from '../components/Markdown'
import { ChatBoosters } from '../components/boosters/DashboardChatBoost'
import ThinkingPanel from '../components/ThinkingPanel'
import { useApp } from '../hooks/useAppState'
import { findCapability, routeCapabilities, needsFreshInfo, capabilitySystem } from '../capabilities'
import { loadMemories, rememberFromText, formatMemoryBlock } from '../lib/memory'
import { loadOfflineQueue, enqueueOffline, dequeueOffline } from '../lib/offlineQueue'
import { decodeSharePayload } from '../lib/shareLink'
import {
  ollamaChat, ollamaUnload, comfyGenerate, comfyPing, translateImagePrompt, cloudChat, cloudVision, fileToBase64, webLookup, keyedCloudChat,
} from '../engine'
import { storage } from '../lib/storage'
import { wantsTimeInfo, fetchUrlText } from '../weblive'
import { runLocalTool } from '../lib/chatTools'
import { runEducationTool } from '../lib/chatEducation'
import { runPowerTool, getPersonalStylePrompt } from '../lib/chatPower'
import { fetchTopicImages, extractImageTopic, shouldShowImages } from '../lib/webImages'
import { agentBrowseSearch } from '../lib/agentBrowse'
import LoginRequiredModal from '../components/LoginRequiredModal'
import { useRecognition, useSpeaking } from '../hooks/useSpeech'
import { saveGeneratedImage, saveTextFile, saveBlobFile } from '../fileExport'
import { cleanWebNotesForProvider } from '../context-clean'

function uid() {
  try { return crypto.randomUUID() } catch { return `m_${Date.now()}_${Math.random().toString(16).slice(2)}` }
}

const SUGGESTIONS = [
  { icon: 'CloudSun', title: 'ما الطقس اليوم؟', desc: 'بحث ويب حقيقي بمصادره', text: 'ما حالة الطقس اليوم في القدس؟ واذكر المصدر.', cap: 'web-search' },
  { icon: 'LayoutTemplate', title: 'ابنِ لي تطبيقاً', desc: 'صفحة كاملة جاهزة للعمل', text: 'ابنِ لي تطبيق ويب كامل لإدارة المهام اليومية بواجهة عربية أنيقة.', cap: 'web-app' },
  { icon: 'ListChecks', title: 'اختبرني', desc: 'اختبار تفاعلي بدرجة وشرح', text: 'اصنع لي اختباراً تفاعلياً من 6 أسئلة في أساسيات JavaScript.', cap: 'quiz-maker' },
  { icon: 'Image', title: 'ولّد صورة', desc: 'من وصف نصي إلى صورة', text: 'مدينة عربية مستقبلية عند الغروب، إضاءة نيون، تفاصيل سينمائية', cap: 'image-gen' },
]

const SLASH = [
  { cmd: '/بحث', cap: 'web-search', label: 'بحث ويب حقيقي', icon: 'Globe' },
  { cmd: '/تصفح', cap: 'web-search', label: 'الذكاء يتصفح بنفسه عبر Google', icon: 'Globe' },
  { cmd: '/صورة', cap: 'image-gen', label: 'توليد صورة', icon: 'Image' },
  { cmd: '/اختبار', cap: 'quiz-maker', label: 'اختبار تفاعلي', icon: 'ListChecks' },
  { cmd: '/بطاقات', cap: 'flashcards', label: 'بطاقات حفظ', icon: 'Layers' },
  { cmd: '/كود', cap: 'web-app', label: 'بناء تطبيق', icon: 'Code2' },
  { cmd: '/تلخيص', cap: 'book-summary', label: 'تلخيص نص', icon: 'Book' },
  { cmd: '/ترجمة', cap: 'translate', label: 'ترجمة احترافية', icon: 'Languages' },
  { cmd: '/درس', cap: 'learn-mistakes', label: 'استخراج درس من خطأ', icon: 'Brain' },
]

const STAGE_LABEL = {
  search: 'بحث في الويب',
  vision: 'قراءة الصورة',
  image: 'توليد الصورة',
  think: 'التوليد',
}

const MAX_ATTACHMENTS = 10
const MAX_TEXT_CHARS = 20000
const LEGENDARY_ROUTE_ID = '__legendary_all__'

const SLASH_COMMANDS = [
  { cmd: '/بحث', label: 'بحث ويب فوري', insert: 'ابحث في الويب عن: ' },
  { cmd: '/تصفح', label: 'الذكاء يتصفح بنفسه عبر Google', insert: '/تصفح ' },
  { cmd: '/ترجم', label: 'ترجمة للإنجليزية', insert: 'ترجم إلى الإنجليزية: ' },
  { cmd: '/لخص', label: 'تلخيص', insert: 'لخّص التالي: ' },
  { cmd: '/صورة', label: 'توليد صورة', insert: 'ارسم صورة عن: ' },
  { cmd: '/جدول', label: 'تحويل لجدول', insert: 'حوّل المعلومات التالية إلى جدول Markdown واضح:\n' },
  { cmd: '/كود', label: 'كتابة كود', insert: 'اكتب كودًا لـ: ' },
  { cmd: '/قارن', label: 'مقارنة بين خيارين', insert: '/قارن ' },
  { cmd: '/اشرح', label: 'شرح مبسط مع مثال', insert: 'اشرح ببساطة مع مثال عملي: ' },
]

export default function Chat({ capabilityId, setCapabilityId, droppedFiles, onDroppedHandled }) {
  const {
    settings, setSettings, ollama, conversations, activeId, setActiveId, createConversation, updateConversation,
    pushToast, localReady, lessons, addLesson, recordActivity, user,
  } = useApp()

  const conv = conversations.find((c) => c.id === activeId) || null
  const explicitCap = findCapability(capabilityId)
  const legendaryMode = capabilityId === LEGENDARY_ROUTE_ID

  const [messages, setMessages] = useState(conv?.messages || [])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [feedbackFor, setFeedbackFor] = useState(null)
  const [voiceMode, setVoiceMode] = useState(false)
  const [followUps, setFollowUps] = useState([])
  const [feedbackText, setFeedbackText] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editText, setEditText] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findIdx, setFindIdx] = useState(0)
  const [showTemplates, setShowTemplates] = useState(false)
  const [plusOpen, setPlusOpen] = useState(false)
  const [msgFilter, setMsgFilter] = useState('all')
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [quickPrompts, setQuickPrompts] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_chat_quick_prompts') || '[]') } catch { return [] } })
  const [improving, setImproving] = useState(false)
  const [rewriting, setRewriting] = useState(false)
  const draftRef = useRef('')
  const busyRef = useRef(false)
  const prevConvRef = useRef(activeId)

  const skipSync = useRef(null)
  const scrollRef = useRef(null)
  const messagesRef = useRef(messages)
  const convIdRef = useRef(activeId)
  const abortRef = useRef(null)
  const cancelRef = useRef(false)
  const fileRef = useRef(null)

  const { speaking, say, stop: stopSpeak } = useSpeaking()
  const recognition = useRecognition('ar-SA')

  const slashMatches = useMemo(() => {
    const d = draft.trim()
    if (!d.startsWith('/')) return []
    return SLASH.filter((s) => s.cmd.startsWith(d) || d === '/')
  }, [draft])

  const PROMPT_TEMPLATES = [
    { label: 'لخّص باختصار', text: 'لخّص النص التالي في نقاط قصيرة واضحة:\n' },
    { label: 'اشرح ببساطة', text: 'اشرح لي الموضوع التالي بأسلوب بسيط مع مثال من الحياة اليومية: ' },
    { label: 'مثال عملي', text: 'أعطِ مثالًا عمليًا مفصّلًا على: ' },
    { label: 'قارن بين شيئين', text: 'قارن بين الشيئين التاليين في جدول، مع خلاصة في النهاية:\n١) \n٢) ' },
    { label: 'خطة مذاكرة', text: 'ضع لي خطة مذاكرة من 7 أيام لموضوع: ' },
    { label: 'صحّح لغتي', text: 'صحّح النص التالي لغويًا وأسلوبيًا، واذكر أهم 3 ملاحظات:\n' },
    { label: 'أفكار إبداعية', text: 'اقترح 10 أفكار إبداعية عملية حول: ' },
    { label: 'راجع هذا الكود', text: 'راجع الكود التالي، ابحث عن الأخطاء وحسّن الأداء والأمان، ثم اشرح كل تغيير:\n```\n```' },
  ]

  /* بحث داخل المحادثة الحالية */
  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase()
    if (!q) return []
    return messages.map((m, i) => (String(m.content || '').toLowerCase().includes(q) ? i : -1)).filter((i) => i >= 0)
  }, [findQuery, messages])
  useEffect(() => { setFindIdx(0) }, [findQuery, activeId])
  const goFind = (dir) => {
    if (!findMatches.length) return
    const next = ((findIdx + dir) % findMatches.length + findMatches.length) % findMatches.length
    setFindIdx(next)
    const mid = messages[findMatches[next]]?.id
    if (mid) document.querySelector(`[data-msg="${mid}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const exportConversationMD = async () => {
    if (!messages.length) { pushToast('لا رسائل لتصديرها بعد', 'warn'); return }
    const title = conv?.title || 'محادثة'
    const lines = [`# ${title}`, `تُصدير بتاريخ: ${new Date().toLocaleString('ar-EG-u-nu-latn')}`, '']
    for (const m of messages) {
      lines.push(`## ${m.role === 'user' ? 'أنت' : 'المساعد'}${m.model ? ` (${m.model})` : ''}`, '', String(m.content || ''))
      if (m.attachments?.length) lines.push('', `_مرفقات: ${m.attachments.map((a) => a.name || 'مرفق').join('، ')}_`)
      lines.push('')
    }
    const name = `${title.replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 40) || 'conversation'}.md`
    await saveTextFile(lines.join('\n'), name, 'text/markdown;charset=utf-8')
    pushToast('نُزّلت المحادثة كاملة كملف Markdown', 'ok')
  }

  const [loginOpen, setLoginOpen] = useState(false)

  /* مزود النموذج الحالي لمهام جانبية خفيفة (تحسين صياغة/عناوين/إعادة صياغة) */
  const callCurrentModel = async (system, userText, signal) => {
    if (!user) {
      setLoginOpen(true)
      throw new Error('تسجيل الدخول بواسطة Google مطلوب لاستخدام الذكاء الاصطناعي')
    }
    const styledSystem = system + getPersonalStylePrompt()
    if (settings.provider === 'local') {
      if (!settings.localModel) throw new Error('اختر نموذجًا محليًا أولًا')
      return await ollamaChat({ model: settings.localModel, messages: [{ role: 'system', content: styledSystem }, { role: 'user', content: userText }], temperature: 0.4, numCtx: Math.max(settings.numCtx || 8192, 8192), signal })
    }
    if (settings.provider === 'cloudkey') {
      /* Grounding: عند تفعيله مع Gemini يبحث النموذج بنفسه في Google وتعود المصادر مع الرد */
      if (!settings.cloudModel) throw new Error('اختر نموذج المزود أولًا من الإعدادات')
      return await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: styledSystem, messages: [{ role: 'user', content: userText }], grounding: !!settings.googleGrounding, signal })
    }
    if (!settings.cloudModel) throw new Error('اختر نموذجًا سحابيًا أولًا من الإعدادات')
    return await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: styledSystem, messages: [{ role: 'user', content: userText }], profile: settings.cloudProfile, signal })
  }

  /* رؤية محلية لأدوات التعليم المدمجة في المحادثة (أسئلة من صورة/تصحيح إجابة مكتوبة) */
  const askVisionChat = async (prompt, b64) => {
    if (!user) {
      setLoginOpen(true)
      throw new Error('تسجيل الدخول مطلوب لتحليل الصور بالذكاء الاصطناعي')
    }
    if (settings.provider === 'local' && settings.localModel) {
      return await ollamaChat({ model: settings.localModel, messages: [{ role: 'user', content: prompt, images: [b64] }], temperature: 0.3, numCtx: Math.max(settings.numCtx || 8192, 16384) })
    }
    return cloudVision({ prompt, imageUrls: [`data:image/png;base64,${b64}`] })
  }

  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => { busyRef.current = busy }, [busy])
  const sendRef = useRef(null)
  useEffect(() => { sendRef.current = send })

  /* مسودة منفصلة محفوظة لكل محادثة */
  useEffect(() => {
    const prev = prevConvRef.current
    if (prev === activeId) return
    try {
      const map = JSON.parse(localStorage.getItem('aios_chat_drafts') || '{}')
      if (prev) { if (draftRef.current) map[prev] = draftRef.current; else delete map[prev] }
      localStorage.setItem('aios_chat_drafts', JSON.stringify(map))
      setDraft(map[activeId] || '')
    } catch { setDraft('') }
    prevConvRef.current = activeId
  }, [activeId])

  /* إرسال مجدول: يُحفظ في المتصفح ويُرسل تلقائيًا عند حلول وقته والمحادثة مفتوحة */
  const loadSched = () => { try { return JSON.parse(localStorage.getItem('aios_scheduled_sends') || '[]') } catch { return [] } }
  const saveSched = (list) => { try { localStorage.setItem('aios_scheduled_sends', JSON.stringify(list)) } catch { /* ignore */ } }
  const scheduleCurrentDraft = () => {
    const text = draft.trim()
    if (!text) { pushToast('اكتب الرسالة أولًا ثم جدولها', 'warn'); return }
    const minsInput = window.prompt('إرسال الرسالة بعد كم دقيقة؟ (1 – 1440)', '30')
    if (minsInput == null) return
    const mins = Math.round(Number(minsInput))
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) { pushToast('عدد دقائق غير صالح', 'warn'); return }
    saveSched([...loadSched(), { id: uid(), convId: activeId, text, at: Date.now() + mins * 60000 }])
    setDraft('')
    pushToast(`ستُرسل رسالتك بعد ${mins} دقيقة في هذه المحادثة — أبقِ المنصة مفتوحة`, 'ok')
  }
  useEffect(() => {
    const tick = () => {
      const now = Date.now()
      const list = loadSched()
      if (!list.length) return
      const due = list.filter((e) => e.at <= now)
      if (!due.length) return
      const remain = list.filter((e) => e.at > now)
      const ready = due.filter((e) => e.convId === convIdRef.current && !busyRef.current)
      const hold = due.filter((e) => !(e.convId === convIdRef.current && !busyRef.current))
      saveSched([...remain, ...hold])
      for (const e of ready) { send(e.text); pushToast('أُرسلت رسالتك المجدولة الآن', 'ok') }
    }
    const t = setInterval(tick, 15000)
    tick()
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const improveDraft = async () => {
    const text = draft.trim()
    if (!text || improving) return
    setImproving(true)
    try {
      const out = await callCurrentModel('أنت محرر لغوي. أعد صياغة رسالة المستخدم بوضوح واحترافية مع الحفاظ على كل المعلومات والنية، وأعد النص المحسّن فقط دون أي مقدمات أو شرح.', text)
      const cleaned = String(out || '').trim()
      if (cleaned) { setDraft(cleaned.slice(0, 12000)); pushToast('حُسّنت صياغة مسودتك — راجعها قبل الإرسال', 'ok') }
    } catch (err) { pushToast(err?.message || 'تعذّر تحسين الصياغة', 'warn') } finally { setImproving(false) }
  }

  const rewriteStyle = async (m, styleLabel, instruction) => {
    if (rewriting || busy) return
    setRewriting(true)
    try {
      const out = await callCurrentModel(`أنت محرر. ${instruction} حافظ على كل المعلومات المهمة، وأعد الرد الجديد فقط.`, String(m.content || '').slice(0, 8000))
      const cleaned = String(out || '').trim()
      if (!cleaned) throw new Error('أعاد النموذج ردًا فارغًا')
      const msg = { id: uid(), role: 'assistant', content: cleaned, model: settings.provider === 'local' ? (settings.localModel || 'local') : 'cloud', ms: 0 }
      const next = [...messagesRef.current, msg]
      messagesRef.current = next
      setMessages(next)
      updateConversation(activeId, { messages: next })
      pushToast(`أُعيدت صياغة الرد: ${styleLabel}`, 'ok')
    } catch (err) { pushToast(err?.message || 'تعذّرت إعادة الصياغة', 'warn') } finally { setRewriting(false) }
  }

  const aiTitle = async () => {
    if (!messages.length) { pushToast('لا رسائل بعد لتسميتها', 'warn'); return }
    try {
      const sample = messages.slice(0, 6).map((m) => `${m.role === 'user' ? 'المستخدم' : 'المساعد'}: ${String(m.content || '').slice(0, 300)}`).join('\n')
      const out = await callCurrentModel('ولّد عنوانًا قصيرًا (3-6 كلمات) لهذه المحادثة بالعربية. أعد العنوان فقط دون علامات اقتباس أو نقطة في النهاية.', sample)
      const title = String(out || '').trim().replace(/^["«]|["».]$/g, '').slice(0, 60)
      if (title) { updateConversation(activeId, { title }); pushToast(`العنوان الجديد: ${title}`, 'ok') }
    } catch (err) { pushToast(err?.message || 'تعذّر توليد العنوان', 'warn') }
  }

  const exportSelectedMD = async () => {
    const sel = messages.filter((m) => selectedIds.has(m.id))
    if (!sel.length) return
    const title = conv?.title || 'محادثة'
    const lines = [`# مقتطف من محادثة: ${title}`, `تُصدير بتاريخ: ${new Date().toLocaleString('ar-EG-u-nu-latn')}`, '']
    for (const m of sel) lines.push(`## ${m.role === 'user' ? 'أنت' : 'المساعد'}${m.model ? ` (${m.model})` : ''}`, '', String(m.content || ''), '')
    await saveTextFile(lines.join('\n'), `selected-${Date.now()}.md`, 'text/markdown;charset=utf-8')
    pushToast(`نُزّل ${sel.length} رسالة محددة كملف Markdown`, 'ok')
  }

  const addQuickPrompt = () => {
    const label = window.prompt('اسم الاختصار (يظهر على الزر):')
    if (!label) return
    const text = window.prompt('نص الرسالة التي ستُملأ في حقل الكتابة عند الضغط على الزر:')
    if (!text) return
    const next = [...quickPrompts, { label: label.trim().slice(0, 30), text: text.trim().slice(0, 2000) }].slice(-12)
    setQuickPrompts(next)
    try { localStorage.setItem('aios_chat_quick_prompts', JSON.stringify(next)) } catch { /* ignore */ }
    pushToast('أُضيف الاختصار إلى أزرارك السريعة', 'ok')
  }

  const historySuggestions = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const c of conversations) {
      if (c.id === activeId) continue
      for (const m of c.messages || []) {
        if (m.role !== 'user') continue
        const t = String(m.content || '').trim().replace(/\s+/g, ' ')
        if (t.length < 8 || seen.has(t)) continue
        seen.add(t)
        out.push(t.slice(0, 70))
        if (out.length >= 5) return out
      }
    }
    return out
  }, [conversations, activeId])

  const convStats = useMemo(() => {
    const u = messages.filter((m) => m.role === 'user').length
    const chars = messages.reduce((s, m) => s + String(m.content || '').length, 0)
    return { u, a: messages.length - u, tokens: Math.round(chars / 4) }
  }, [messages])

  useEffect(() => { convIdRef.current = activeId }, [activeId])
  useEffect(() => { messagesRef.current = messages }, [messages])
  /* استقبال مقطع مرسل من استوديو الفيديو في قسم التعليم (عند التحميل وعند كل وصول لهذا القسم) */
  useEffect(() => {
    let cancelled = false
    const consumePending = async () => {
      let raw = null
      try { raw = sessionStorage.getItem('aios_pending_chat_video') } catch { /* ignore */ }
      if (!raw) return
      try { sessionStorage.removeItem('aios_pending_chat_video') } catch { /* ignore */ }
      try {
        const pending = JSON.parse(raw)
        const blob = await (await fetch(pending.dataUrl)).blob()
        const file = new File([blob], pending.name || 'aios-wan-video.webm', { type: blob.type || 'video/webm' })
        let attachment = null
        try {
          const uploaded = await storage.upload(file, file.name)
          attachment = { id: uid(), kind: 'video', url: uploaded.url, bucket: uploaded.bucket, path: uploaded.path, name: file.name, size: file.size }
        } catch {
          attachment = { id: uid(), kind: 'video', url: URL.createObjectURL(file), name: file.name, size: file.size }
        }
        setAttachments((prev) => (prev.some((a) => a.kind === 'video' && a.name === file.name) ? prev : [...prev, attachment]))
        setDraft((prev) => prev || 'هذا مقطع فيديو مولّد من استوديو الفيديو الحقيقي في قسم التعليم — شغّله من المرفق.')
        pushToast('وصل مقطع الفيديو من الاستوديو كمرفق — اضغط إرسال لعرضه داخل الرسالة', 'ok')
      } catch {
        if (!cancelled) pushToast('تعذّر استلام الفيديو من الاستوديو — أعد المحاولة من زر الإرسال للمحادثة', 'warn')
      }
    }
    consumePending()
    const onArrive = () => { consumePending() }
    window.addEventListener('hashchange', onArrive)
    window.addEventListener('aios-pending-chat-video', onArrive)
    return () => {
      cancelled = true
      window.removeEventListener('hashchange', onArrive)
      window.removeEventListener('aios-pending-chat-video', onArrive)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (skipSync.current && skipSync.current === activeId) {
      skipSync.current = null
      return
    }
    const next = conv?.messages || []
    messagesRef.current = next
    setMessages(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, conv?.id])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages])

  useEffect(() => {
    const handler = () => fileRef.current?.click()
    window.addEventListener('aios:attach', handler)
    return () => window.removeEventListener('aios:attach', handler)
  }, [])

  /* استقبال أمر جاهز من مكتبة الأوامر أو لوحة القيادة */
  useEffect(() => {
    const handler = (e) => {
      const text = e.detail?.text
      if (typeof text === 'string' && text) setDraft(text)
      if (e.detail?.capabilityId) setCapabilityId(e.detail.capabilityId)
    }
    window.addEventListener('aios:prompt', handler)
    return () => window.removeEventListener('aios:prompt', handler)
  }, [setCapabilityId])

  /* Esc يوقف التوليد */
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && busy) { cancelRef.current = true; try { abortRef.current?.abort() } catch { /* ignore */ } }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy])

  const mutate = useCallback((fn) => {
    messagesRef.current = fn(messagesRef.current)
    setMessages(messagesRef.current)
  }, [])

  const patchAssistant = useCallback((convId, msgId, patch) => {
    if (convIdRef.current !== convId) return
    mutate((prev) => prev.map((m) => (m.id === msgId ? { ...m, ...patch } : m)))
  }, [mutate])

  const appendAssistant = useCallback((convId, msgId, piece) => {
    if (convIdRef.current !== convId) return
    mutate((prev) => prev.map((m) => (m.id === msgId ? { ...m, content: (m.content || '') + piece } : m)))
  }, [mutate])

  const appendThinking = useCallback((convId, msgId, piece) => {
    if (convIdRef.current !== convId) return
    mutate((prev) => prev.map((m) => (m.id === msgId ? { ...m, thinking: (m.thinking || '') + piece } : m)))
  }, [mutate])

  /* تفكير البحث: سطر لكل خطوة مع مصدرها — يُعرض حيًّا ويبقى كملخص بعد الاكتمال.
     منع التكرار: نفس النطاق لا يُعرض مرتين في نفس الرد أبدًا. */
  const appendSearchThought = useCallback((convId, msgId, line, host) => {
    if (convIdRef.current !== convId || !line) return
    mutate((prev) => prev.map((m) => {
      if (m.id !== msgId) return m
      const thoughts = [...(m.searchThoughts || [])]
      if (thoughts.includes(line)) return m
      if (host) {
        const h = String(host).toLowerCase()
        const already = thoughts.some((t) => t.includes(h))
        if (already) return m
      }
      thoughts.push(line)
      return { ...m, searchThoughts: thoughts }
    }))
  }, [mutate])

  const setStage = useCallback((convId, msgId, label, status) => {
    if (convIdRef.current !== convId) return
    mutate((prev) => prev.map((m) => {
      if (m.id !== msgId) return m
      const stages = [...(m.stages || [])]
      const i = stages.findIndex((s) => s.label === label)
      if (i === -1) stages.push({ label, status })
      else stages[i] = { label, status }
      return { ...m, stages }
    }))
  }, [mutate])

  const buildSystem = (cap) => {
    let base = `أنت "AI OS" — مساعد ذكي داخل مساحة عمل عربية متكاملة. أجب بالعربية الفصحى المبسطة دائماً إلا إذا طلب المستخدم غير ذلك. نسّق ردودك بـ Markdown (عناوين، قوائم، جداول). ضع أي كود داخل كتلة مسيّجة مع اسم اللغة. كن دقيقاً وصريحاً، ولا تخترع مصادر أو أرقاماً، ونبّه عند وجود شك.`
    const who = String(settings.userName || '').trim()
    if (who) base += `\n\nاسم المستخدم الذي تخاطبه الآن: ${who}. خاطبه باسمه عند المناسبة ولا تسأله عن اسمه مرة أخرى.`
    const memoryBlock = formatMemoryBlock(loadMemories())
    if (memoryBlock) base += `\n\n${memoryBlock}`
    try { const room = JSON.parse(localStorage.getItem('aios_active_room_v1') || 'null'); if (room?.title) base += `\n\n[مساحة فريق نشطة: ${room.title} — المستخدم يعمل ضمن فريق؛ حافظ على سياق هذا المشروع في ردودك]` } catch { /* ignore */ }
    if (cap) base += `\n\n${capabilitySystem(cap)}`
    if (settings.webSearch) base += `\n\nعندما تُرفق معلومات حديثة من الويب في الرسالة، اعتمدها أولاً واذكر مصدرها وتاريخها.`
    const learned = (lessons || []).slice(0, 6).filter((l) => l.lesson)
    if (learned.length) {
      base += `\n\n[دروس مستفادة — لا تكرّر هذه الأخطاء]\n${learned.map((l, i) => `${i + 1}. ${l.lesson}`).join('\n')}`
    }
    return base
  }

  const handleFiles = async (files) => {
    if (!files?.length) return
    if (uploading) { pushToast('انتظر اكتمال معالجة المرفقات الحالية', 'warn'); return }
    const incoming = Array.from(files)
    const available = Math.max(0, MAX_ATTACHMENTS - attachments.length)
    if (incoming.length > available) pushToast(`الحد الأقصى ${MAX_ATTACHMENTS} مرفقات للرسالة`, 'warn')
    if (!available) return
    setUploading(true)
    try {
      for (const file of incoming.slice(0, available)) {
        if (file.type.startsWith('image/')) {
          const uploadApproved = window.confirm(`لإرفاق «${file.name || 'الصورة'}» سيُرفع الملف إلى مساحة تخزين خاصة بحسابك في Supabase، وسيكون الوصول إليه محصوراً بحسابك. لن تُرسل الصورة إلى نموذج الذكاء الاصطناعي إلا بعد موافقة منفصلة عند الإرسال السحابي. هل توافق على رفعها؟`)
          if (!uploadApproved) continue
          const uploaded = await storage.upload(file, file.name || 'image.png')
          setAttachments((a) => [...a, { id: uid(), kind: 'image', url: uploaded.url, bucket: uploaded.bucket, path: uploaded.path, name: file.name, size: file.size }])
        } else if (file.type.startsWith('video/') || /\.(webm|mp4|mov|m4v)$/i.test(file.name)) {
          if (file.size > 25 * 1024 * 1024) { pushToast('الفيديو أكبر من 25 ميغابايت — قصّره أو اضغطه أولًا', 'warn'); continue }
          const uploadApproved = window.confirm(`لإرفاق الفيديو «${file.name || 'الفيديو'}» سيُرفع إلى مساحة تخزين خاصة بحسابك في Supabase، وسيكون الوصول إليه محصورًا بحسابك. لن يُرسل الفيديو إلى نموذج الذكاء الاصطناعي — يظهر في المحادثة للعرض فقط. هل توافق على رفعه؟`)
          if (!uploadApproved) continue
          try {
            const uploaded = await storage.upload(file, file.name || 'video.webm')
            setAttachments((a) => [...a, { id: uid(), kind: 'video', url: uploaded.url, bucket: uploaded.bucket, path: uploaded.path, name: file.name, size: file.size }])
          } catch {
            setAttachments((a) => [...a, { id: uid(), kind: 'video', url: URL.createObjectURL(file), name: file.name, size: file.size }])
            pushToast('تعذّر رفع الفيديو للتخزين — سيُعرض في هذه الجلسة فقط ولن يُحفظ بعد التحديث', 'warn')
          }
        } else if (/\.(txt|md|json|csv|js|jsx|ts|tsx|py|html|css|sql|yaml|yml|xml|log)$/i.test(file.name) || file.type.startsWith('text/')) {
          const text = await file.text()
          setAttachments((a) => [...a, { id: uid(), kind: 'text', name: file.name, size: file.size, text: text.slice(0, MAX_TEXT_CHARS) }])
          if (text.length > MAX_TEXT_CHARS) pushToast(`${file.name}: اقتُصر النص المقروء على ${MAX_TEXT_CHARS.toLocaleString('ar')} حرف`, 'info')
        } else {
          pushToast(`نوع الملف ${file.name} غير مدعوم — الصور والفيديو والملفات النصية فقط`, 'warn')
        }
      }
    } catch (err) {
      pushToast(err?.say || 'تعذّر رفع الملف', 'error')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const confirmCloudTransfer = (atts, fallback = false, imageMode = false) => {
    const detail = atts.length
      ? `\nالمرفقات: ${atts.map((a) => `${a.name || 'مرفق'} (${a.kind === 'image' ? 'صورة' : a.kind === 'video' ? 'فيديو' : 'نص'}${a.size ? `، ${(a.size / (1024 * 1024)).toFixed(1)} MB` : ''})`).join('، ')}.`
      : ''
    const scope = fallback
      ? 'سيُرسل طلبك وسياق المحادثة والنصوص المرفقة إلى المحرّك السحابي للاحتياط. لن تُرسل الصور في هذا الاحتياط.'
      : imageMode
        ? `سيُرسل وصفك والنصوص المرفقة إلى خدمة توليد الصور السحابية. الصورة المرفقة نفسها وسجل المحادثة لا يُرسلان في هذا المسار.${atts.some((a) => a.kind === 'text') ? detail : ''}`
        : `سيُرسل طلبك${atts.some((a) => a.kind === 'text') ? ' ومحتوى الملفات النصية المرفقة' : ''}${atts.some((a) => a.kind === 'image') ? ' والصور المرفقة للتحليل' : ''} إلى المحرّك السحابي؛ وقد يُرسل سياق المحادثة النصي بحسب نوع الطلب.${detail}`
    return window.confirm(`${scope}\n\nهل توافق على هذا الإرسال؟`)
  }

  const send = async (overrideText, capOverride, attachmentOverride) => {
    let activeCaps = capOverride
      ? [findCapability(typeof capOverride === 'string' ? capOverride : capOverride.id)].filter(Boolean)
      : explicitCap
        ? [explicitCap]
        : (settings.autoRoute !== false || legendaryMode
          ? routeCapabilities((overrideText ?? draft).trim(), legendaryMode ? 5 : 3, legendaryMode)
          : [])
    const capMode = capOverride || explicitCap ? 'manual' : legendaryMode ? 'legendary' : settings.autoRoute !== false ? 'auto' : 'none'
    let typed = (overrideText ?? draft).trim()
    const compareMode = /^\/قارن\s+/.test(typed)
    if (compareMode) typed = typed.replace(/^\/قارن\s+/, '').trim()
    if (!typed || busy) return
    try { rememberFromText(typed) } catch { /* ignore */ }
    /* أدوات المنصة المحلية مدمجة في المحادثة بصمت: تُنفَّذ فورًا من نص الرسالة
       (كلمات مرور، تحويلات، حسابات…) دون نموذج أو اتصال أو أي واجهة إضافية */
    let localToolText = null
    if (!attachments.length) {
      try { localToolText = await runLocalTool(typed) } catch { localToolText = null }
    }
    if (!localToolText) {
      try {
        localToolText = await runEducationTool(typed, {
          ask: (sys, usr) => callCurrentModel(sys, usr),
          askVision: askVisionChat,
          settings,
          attachments,
          storage,
        })
      } catch { localToolText = null }
    }
    if (!localToolText) {
      try {
        localToolText = await runPowerTool(typed, {
          ask: (sys, usr) => callCurrentModel(sys, usr),
          askVision: askVisionChat,
          settings,
          setSettings,
          attachments,
          storage,
        })
      } catch { localToolText = null }
    }
    if (!navigator.onLine && !localToolText) {
      enqueueOffline(typed)
      setQueueCount(loadOfflineQueue().length)
      setDraft('')
      pushToast('لا يوجد اتصال — حُفظت رسالتك وستُرسل تلقائيًا عند عودة الاتصال', 'warn')
      return
    }
    const missingModel = (settings.provider === 'local' && !settings.localModel)
      || (settings.provider === 'cloudkey' && !settings.cloudModel)
    const wantsWebAlone = !!settings.webSearch && (activeCaps.some((c) => c.id === 'web-search' || c.mode === 'web') || needsFreshInfo(typed) || wantsTimeInfo(typed) || /(?:^|\s)(?:ما|من|أين|اين|متى|كم|لماذا|كيف|هل)(?=\s|$)/.test(typed) || /(أفضل|أرخص|أطول|أكبر|أحدث|آخر|اليوم|سعر|طقس|نتيجة|أخبار)/.test(typed) || settings.aiBrowse || /https?:\/\//.test(typed) || /^\s*\/(بحث|تصفح|search|browse)\b/.test(typed))
    /* بوابة الدخول: التصفح حر، لكن رسائل الذكاء الاصطناعي تحتاج Google — الأدوات المحلية الحتمية تبقى للضيوف */
    if (!user && !localToolText && !wantsWebAlone) {
      setLoginOpen(true)
      pushToast('تسجيل الدخول بواسطة Google مطلوب لإرسال الرسائل للذكاء الاصطناعي — يمكنك متابعة التصفح كضيف', 'warn')
      return
    }
    if (missingModel && !wantsWebAlone && !localToolText) {
      pushToast(settings.provider === 'local' ? 'اختر نموذجاً محلياً أولاً' : 'اختر مزوّداً ونموذجاً سحابياً من الإعدادات أولاً', 'warn')
      return
    }
    if (missingModel && wantsWebAlone) pushToast('لا نموذج مختار بعد — سأعرض نتائج بحث الويب فقط', 'warn')

    const atts = attachmentOverride || attachments
    /* قدرات حسب المرفقات: صورة مرفقة تعني تحليل صورة، وملف نصي يعني تلخيص/تحليل محتواه ما لم توجد قدرة أخصّ */
    if (!capOverride && !explicitCap) {
      const ids = new Set(activeCaps.map((c) => c.id))
      if (atts.some((a) => a.kind === 'image') && !ids.has('image-analysis') && !ids.has('image-gen')) {
        const c = findCapability('image-analysis')
        if (c) { activeCaps = [c, ...activeCaps]; ids.add(c.id) }
      }
      if (atts.some((a) => a.kind === 'text') && !ids.has('book-summary') && !ids.has('data-analysis') && !ids.has('super-analyst')) {
        const c = findCapability('book-summary')
        if (c) activeCaps = [...activeCaps, c].slice(0, 5)
      }
    }
    const activeCap = activeCaps[0] || null
    /* توليد الصور بنموذج ComfyUI المحلي على جهاز المستخدم مستقل عن مزود المحادثة:
     * إن كان متاحًا لا حاجة لموافقة إرسال سحابي أصلًا. */
    let comfyReadyEarly = false
    if (activeCaps.some((c) => c.mode === 'image')) {
      try { comfyReadyEarly = await comfyPing() } catch { comfyReadyEarly = false }
    }
    if (!localToolText && settings.provider !== 'local' && !comfyReadyEarly && !confirmCloudTransfer(atts, false, activeCaps.some((c) => c.mode === 'image'))) return
    const imageAtts = atts.filter((a) => a.kind === 'image')
    const textAtts = atts.filter((a) => a.kind === 'text')

    let fullPrompt = typed
    for (const t of textAtts) {
      fullPrompt += `\n\n--- ملف مرفق: ${t.name} ---\n${t.text}`
    }
    /* روابط داخل الرسالة: اجلب محتوى الصفحة فعليًا (أي موقع) واحقنه في السياق قبل التوليد */
    const urlSources = []
    let urlNotesText = ''
    const foundUrls = [...new Set(typed.match(/https?:\/\/[^\s<>"')]+/g) || [])].slice(0, 2)
    for (const u of foundUrls) {
      try {
        const fetched = await fetchUrlText(u)
        if (fetched?.notes) {
          fullPrompt += `\n\n--- محتوى الرابط: ${fetched.title} (${u}) ---\n${fetched.notes}`
          urlNotesText += `\n\n### ${fetched.title}\n${u}\n\n${fetched.notes}`
          for (const s of fetched.sources || []) urlSources.push(s)
        }
      } catch { /* تجاهل — سيجيب بالبحث العام */ }
    }

    let convId = activeId
    const currentConv = conversations.find((c) => c.id === convId)
    const isNewConversation = !convId || !currentConv
    if (isNewConversation) {
      convId = createConversation({ title: typed.slice(0, 48), capabilityId: activeCap?.id || null })
      convIdRef.current = convId
      skipSync.current = convId
    }

    const baseMessages = activeId === convId ? messagesRef.current : (currentConv?.messages || [])
    const userMsg = {
      id: uid(), role: 'user', content: typed,
      attachments: atts.map((a) => ({ kind: a.kind, name: a.name, size: a.size, url: a.url, ...(a.kind === 'text' ? { text: a.text } : {}) })),
    }
    const assistantMsg = { id: uid(), role: 'assistant', content: '', streaming: true, stages: [], cap: activeCap?.id || null, caps: activeCaps.map((c) => c.id), capMode }
    const nextMessages = [...baseMessages, userMsg, assistantMsg]

    messagesRef.current = nextMessages
    setMessages(nextMessages)
    setDraft('')
    setAttachments([])
    setFeedbackFor(null)
    setBusy(true)
    cancelRef.current = false
    const startedAt = Date.now()
    let activityStatus = 'success'
    recordActivity({ title: 'ردّ محادثة', area: 'المحادثة', status: 'info', detail: settings.provider === 'local' ? 'محلي' : 'سحابي' })

    const isImageMode = activeCaps.some((c) => c.mode === 'image')
    let finalText = ''

    try {
      abortRef.current = new AbortController()
      const throwIfStopped = () => {
        if (cancelRef.current || abortRef.current?.signal?.aborted) {
          const stopped = new Error('تم الإيقاف')
          stopped.name = 'AbortError'
          throw stopped
        }
      }

      /* بحث ويب حقيقي قبل التوليد — يعمل مع النموذج المحلي أيضاً */
      let notes = ''
      let sources = []
      let directResult = null
      let agentResult = null
      let webEvidence = null
      // بحث الويب احتياطي شامل: كل سؤال حقيقي (استفهامي/حديث/مقارن) يُدعّم بالأدلة
      // قبل التوليد متى كان البحث مفعّلًا — عدا الكود والأدوات المحلية الحتمية.
      const creativeOrCode = activeCaps.some((c) => c.mode === 'code')
      const factualQ = /(?:^|\s)(?:ما|من|أين|اين|متى|كم|لماذا|كيف|هل)(?=\s|$)/.test(typed) || /(أفضل|أرخص|أطول|أكبر|أحدث|آخر|اليوم|سعر|طقس|نتيجة|أخبار)/.test(typed)
      const wantWeb = !localToolText && !!settings.webSearch && !creativeOrCode && !urlSources.length && (activeCaps.some((c) => c.id === 'web-search' || c.mode === 'web') || needsFreshInfo(typed) || wantsTimeInfo(typed) || factualQ || settings.aiBrowse || /https?:\/\//.test(typed) || /^\s*\/(بحث|تصفح|search|browse)\b/.test(typed))
      if (wantWeb) {
        setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'active')
        /* البحث العميق: جولة بحث واحدة واسعة داخل المحرك (مخطط نموذج + ناقد تغطية
           داخلي + اختيار أفضل 5 مصادر وتصفحها) — لا جولة ثانية بصياغة نظام مضافة
           تلوث المصادر. أسئلة الطقس/الوقت خالصة مباشرة أصلًا في المحرك. */
        const isDirectOnlyQ = /(طقس|الجو|حرار|مطر|رياح|weather|forecast)/i.test(typed) || wantsTimeInfo(typed)
        const deep = !isDirectOnlyQ && (activeCap?.pipeline === 'deep-research' || /(قارن|مقارنه|بين .+ و|اخر|أخير|احدث|أحدث|اليوم|نتيجه|عدد الوفيات|عدد سكان)/.test(typed))
        // تصفح ذاتي: النموذج نفسه يبحث في Google ويفتح الصفحات ويقرؤها (أمر /تصفح
        // أو إعداد aiBrowse أو قدرة الباحث المعمّق) — المصادر هي المفتوحة فعليًا فقط،
        // وعند تعذر النموذج/جوجل يعود للمسار العادي أدناه كاحتياط.
        const browseCmd = /^\s*\/(تصفح|browse)(?=\s|$)/i.test(typed)
        const agentQuery = browseCmd ? (typed.replace(/^\s*\/(تصفح|browse)\s*/i, '').trim() || typed) : typed
        const agentMode = !isDirectOnlyQ && (browseCmd || settings.aiBrowse || activeCap?.pipeline === 'deep-research')
        if (agentMode) {
          try {
            const ag = await agentBrowseSearch(agentQuery, {
              askModel: (sys, usr, signal) => callCurrentModel(sys, usr, signal),
              signal: abortRef.current.signal,
              onStep: (line, host) => appendSearchThought(convId, assistantMsg.id, line, host),
              maxSteps: settings.provider === 'local' ? 10 : 12,
              maxSearches: settings.provider === 'local' ? 3 : 4,
              maxOpens: 5,
              googleCseCx: settings.googleCseCx || undefined,
              modelTimeoutMs: settings.provider === 'local' ? 120000 : 60000,
            })
            if (ag?.sources?.length) {
              agentResult = ag
              notes = ag.notes
              sources = ag.sources.slice(0, 12)
              patchAssistant(convId, assistantMsg.id, { sources })
              appendSearchThought(convId, assistantMsg.id, `اعتمدت على ${ag.sources.length} صفحة فتحتها وقرأتها فعليًا عبر Google — هذه هي المصادر:`)
            }
          } catch { agentResult = null }
        }
        const queries = agentResult ? [] : [agentQuery]
        const collected = []
        const mergedSources = []
        let lastGroundingText = ''
        let searchFailed = false
        for (let r = 0; r < queries.length; r += 1) {
          if (abortRef.current?.signal?.aborted) break
          try {
            // eslint-disable-next-line no-await-in-loop
            const look = await webLookup(queries[r], { signal: abortRef.current.signal, deep, groundingFallback: !!settings.googleGrounding, askModel: (sys, usr) => callCurrentModel(sys, usr), selectionLimit: settings.provider === 'local' ? 40 : 150 })
            // احتياطي Gemini Grounding: عند ضعف/غياب نتائج SearXNG والبحث العميق
            if (look.via === 'needs-grounding' && settings.googleGrounding && settings.cloudProvider === 'gemini' && settings.cloudModel) {
              try {
                const gText = await keyedCloudChat({
                  provider: 'gemini',
                  model: settings.cloudModel,
                  system: buildSystem(activeCaps),
                  messages: [{ role: 'user', content: queries[r] }],
                  signal: abortRef.current.signal,
                  grounding: true,
                })
                if (gText) {
                  collected.push(`[احتياطي Gemini Grounding] ${gText}`)
                  lastGroundingText = gText
                  pushToast('تدخّل بحث جوجل الاحتياطي (Gemini Grounding)', 'ok')
                }
              } catch { /* يبقى الاحتياط الفاشل صامتًا وتُستخدم النتائج المتاحة */ }
            }
            if (look.notes) collected.push(queries.length > 1 ? `[جولة ${r + 1}] ${look.notes}` : look.notes)
            /* تفكير البحث الحي: لكل مصدر سطر «بحثت في X — وجدت Y» (النطاق مرة واحدة) */
            for (const s of (look.sources || []).slice(0, 10)) {
              appendSearchThought(convId, assistantMsg.id, `بحثت في ${s.host} — ${s.title}`, s.host)
            }
            if (look.data?.coverageText) appendSearchThought(convId, assistantMsg.id, look.data.coverageText)
            if (look.data?.evidence?.length && !webEvidence) webEvidence = look.data.evidence
            // النتيجة المباشرة الأولى (طقس/وقت/عملات) لا تُستبدل أبدًا بجولة لاحقة
            if (['time', 'weather', 'currency'].includes(look.via) && !directResult) directResult = look
            for (const s of look.sources) {
              if (!mergedSources.some((x) => x.host === s.host)) mergedSources.push(s)
            }
            notes = collected.join('\n\n')
            sources = mergedSources.slice(0, 12)
            patchAssistant(convId, assistantMsg.id, { sources })
          } catch (err) {
            if (cancelRef.current || abortRef.current?.signal?.aborted) throw err
            searchFailed = true
            if (r === queries.length - 1 && !collected.length) {
              setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'fail')
              patchAssistant(convId, assistantMsg.id, { searchWarning: `تعذّر البحث في الويب (${err?.say || err?.message || 'خطأ غير معروف'}). لم تُستخدم نتائج ويب؛ سأجيب من معرفتي.` })
              pushToast(`تعذّر البحث في الويب: ${err?.say || err?.message || 'خطأ'} — سأجيب من معرفتي`, 'warn')
            } else if (collected.length) {
              pushToast('أكملت الجولة الأولى من البحث فقط — النتائج أدناه من المصادر المتاحة', 'warn')
            }
          }
        }
        if (collected.length) {
          setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'done')
          if (searchFailed) {
            patchAssistant(convId, assistantMsg.id, { searchWarning: 'تعذّر إكمال كل جولات البحث؛ الرد يستند فقط إلى نتائج البحث التي جُمعت.' })
            pushToast('تعذّر إكمال كل جولات البحث — سأستخدم النتائج المتاحة فقط', 'warn')
          } else {
            pushToast(deep ? `بحث عميق — اختيرت أفضل ${sources.length} مصادر وتُصفحت` : `بحث ويب — ${sources.length} مصدراً`, 'ok')
          }
        } else if (agentResult) {
          setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'done')
          pushToast(`بحث النموذج بنفسه عبر Google — فتح ${agentResult.sources.length} صفحة وقرأها`, 'ok')
        } else if (!searchFailed && !cancelRef.current) {
          setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'fail')
          patchAssistant(convId, assistantMsg.id, { searchWarning: 'لم يُرجع البحث نتائج قابلة للاستخدام؛ لم تُستخدم مصادر ويب وسأجيب من معرفتي.' })
          pushToast('لم يُرجع بحث الويب نتائج قابلة للاستخدام — سأجيب من معرفتي', 'warn')
        }
      }

      throwIfStopped()
      // النتائج المباشرة (طقس/وقت/عملات) تُعرض أولًا دائمًا — قبل فرع غياب النموذج
      if (['time', 'weather', 'currency'].includes(directResult?.via)) {
        setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'done')
        if (directResult.via === 'weather') {
          finalText = `### 🌦️ الطقس\n\n${directResult.notes || ''}`
        } else if (directResult.via === 'time') {
          const d = directResult.data || {}
          finalText = `### 🕐 الوقت الآن\n\n- **المكان:** ${d.place || 'موقعك الحالي'}\n- **الوقت:** ${d.timeText || ''}\n- **التاريخ:** ${d.dateText || ''}\n- **المنطقة الزمنية:** ${d.timezone || ''}${d.offset ? ` (${d.offset})` : ''}`
        } else {
          const d = directResult.data || {}
          const rows = (d.rates || []).map((r) => `| ${r.code} | ${r.rate} |`).join('\n')
          finalText = `### 💱 أسعار الصرف\n\n**التاريخ:** ${d.date || ''} — **الأساس:** 1 ${d.base || ''}\n\n| العملة | مقابل 1 ${d.base || ''} |\n|---|---|\n${rows}\n\n_بيانات Frankfurter المرجعية اليومية (لا تشمل رسوم التحويل لدى البنوك/الصرافين)._`
        }
        patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
      } else if (agentResult) {
        // إجابة الوكيل المتصفح نفسه: من الصفحات المفتوحة فقط وباستشهاداتها
        finalText = String(agentResult.answer || '').trim().length >= 20
          ? agentResult.answer
          : (agentResult.evidence?.length
            ? `### أهم المعلومات من المصادر\n\n${agentResult.evidence.map((ev, i) => `**${i + 1}. [${ev.title}](${ev.url})** (${ev.host || ''})\n${ev.text}`).join('\n\n')}`
            : agentResult.notes || '')
        patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
      } else if (localToolText) {
        patchAssistant(convId, assistantMsg.id, { content: localToolText, streaming: false })
        finalText = localToolText
      } else if (missingModel) {
        setStage(convId, assistantMsg.id, STAGE_LABEL.search, notes ? 'done' : 'fail')
        const sourceLineItems = String(notes || '').split('\n').filter((l) => l.startsWith('- ')).slice(0, 5).map((line) => {
          const body = line.replace(/^-\s*/, '').trim()
          const url = body.match(/\((https?:\/\/[^)\s]+)\)\s*$/)?.[1] || ''
          const text = url ? body.slice(0, body.lastIndexOf(`(${url})`)).trim() : body
          const title = text.split(' — ')[0].trim() || url
          return { title, text, url }
        }).filter((x) => x.url)
        const evidenceItems = webEvidence?.length ? webEvidence : sourceLineItems
        finalText = evidenceItems.length
          ? `### أهم المعلومات من المصادر\n\n**الموضوع:** ${typed}\n\n${evidenceItems.map((ev, i) => `**${i + 1}. [${ev.title}](${ev.url})** (${ev.host || ''})\n${ev.text}`).join('\n\n')}\n\n---\n_هذه أدلة مستخرجة من الصفحات المفتوحة فعليًا — اختر نموذجًا من الإعدادات للحصول على إجابة محلّلة كاملة._`
          : urlNotesText
            ? `### محتوى الرابط المجلب فعليًا\n${urlNotesText}\n\n---\n_جُلب هذا المحتوى من الرابط مباشرة — اختر نموذجًا من الإعدادات للحصول على إجابة محلّلة منه._`
            : `### لم يُعثر على نتائج\n\nتعذّر جلب معلومات من الويب عن: ${typed}. أعد صياغة الطلب أو تحقق من الاتصال.`
        patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
      } else if (directResult?.via === 'time') {
        setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'done')
        const d = directResult.data || {}
        finalText = `### 🕐 الوقت الآن\n\n- **المكان:** ${d.place || 'موقعك الحالي'}\n- **الوقت:** ${d.timeText || ''}\n- **التاريخ:** ${d.dateText || ''}\n- **المنطقة الزمنية:** ${d.timezone || ''}${d.offset ? ` (${d.offset})` : ''}`
        patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
      } else if (directResult?.via === 'currency') {
        setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'done')
        const d = directResult.data || {}
        const rows = (d.rates || []).map((r) => `| ${r.code} | ${r.rate} |`).join('\n')
        finalText = `### 💱 أسعار الصرف\n\n**التاريخ:** ${d.date || ''} — **الأساس:** 1 ${d.base || ''}\n\n| العملة | مقابل 1 ${d.base || ''} |\n|---|---|\n${rows}\n\n_بيانات Frankfurter المرجعية اليومية (لا تشمل رسوم التحويل لدى البنوك/الصرافين)._`
        patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
      } else if (directResult?.via === 'weather') {
        setStage(convId, assistantMsg.id, STAGE_LABEL.search, 'done')
        finalText = `### 🌦️ الطقس\n\n${directResult.notes || ''}`
        patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
      } else if (isImageMode) {
        setStage(convId, assistantMsg.id, STAGE_LABEL.image, 'active')
        let url = ''
        let note = ''
        const sourcePrompt = notes ? `${fullPrompt}\n\n[معلومات جُمعت من البحث لاستخدامها في تنفيذ الطلب]\n${notes}` : fullPrompt
        const translated = await translateImagePrompt(sourcePrompt, settings.localModel, abortRef.current.signal)
        const imagePrompt = translated.prompt
        const translationNote = translated.translated
          ? `تُرجم الوصف إلى الإنجليزية محلياً عبر ${settings.localModel}.`
          : translated.warning
        const comfyAvailable = comfyReadyEarly || await comfyPing(abortRef.current.signal)
        throwIfStopped()
        if (comfyAvailable) {
          try {
            url = await comfyGenerate(imagePrompt, { signal: abortRef.current.signal })
            note = 'تم التوليد عبر نموذج الصور المحلي على جهازك (ComfyUI) — يعمل مع أي مزود محادثة مختار.'
          } catch (err) {
            if (cancelRef.current || abortRef.current?.signal?.aborted) throw err
            note = `تعذّر إكمال التوليد المحلي عبر ComfyUI (${err?.message || 'خطأ غير معروف'}). لم يُرسَل الوصف لأي خدمة خارجية.`
          }
        } else {
          note = `نموذج الصور المحلي (ComfyUI) غير متصل حاليًا على ${settings.comfyHost || 'http://localhost:8188'}، لذا لم أستطع توليد الصورة. شغّل ComfyUI على جهازك (تطبيق سطح المكتب أو python main.py) وتأكد أن نموذجًا مثبتًا في مجلد models، ثم أعد الطلب — سيعمل مع مزود المحادثة الحالي دون تغييره.`
        }
        if (translationNote) note = `${note} ${translationNote}`
        throwIfStopped()
        setStage(convId, assistantMsg.id, STAGE_LABEL.image, 'done')
        finalText = url
          ? `### الصورة جاهزة\n\n**الوصف:** ${typed}\n\n${note}`
          : `### لم تُولّد الصورة\n\n**الوصف:** ${typed}\n\n${note}`
        patchAssistant(convId, assistantMsg.id, url ? { content: finalText, images: [url], streaming: false } : { content: finalText, streaming: false })
      } else if (settings.provider === 'local') {
        setStage(convId, assistantMsg.id, STAGE_LABEL.think, 'active')
        const allHistory = nextMessages
          .filter((m) => m.id !== assistantMsg.id)
          .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content))
        const history = allHistory.slice(-18).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }))
        const olderContext = allHistory.length > 18
          ? `\n\n[ملخص سياق قديم مضغوط — رسائل سابقة مختصرة]\n${allHistory.slice(0, -18).slice(-12).map((m) => `${m.role === 'user' ? 'المستخدم' : 'المساعد'}: ${String(m.content).slice(0, 220)}`).join('\n')}`
          : ''

        if (history.length && history[history.length - 1].role === 'user') {
          const trimmedNotes = notes ? cleanWebNotesForProvider(notes).slice(0, 9000) : ''
          const extra = trimmedNotes ? `\n\n[معلومات حديثة من الويب — اعتمدها كمصدر موثوق واذكر تاريخها. أجب عن كل جزء من سؤال المستخدم من المصادر المرفقة؛ إن غاب جزء عن المصادر فاذكر ذلك صراحة ولا تخترع رقمًا، وإن وُجدت المعلومة في مصدر ما فاستخدمها واذكر مصدرها]\n${trimmedNotes}` : ''
          history[history.length - 1] = { ...history[history.length - 1], content: (fullPrompt + extra).slice(0, 14000) }
        }

        if (imageAtts.length) {
          try {
            const b64 = await fileToBase64(imageAtts[0].url)
            throwIfStopped()
            history[history.length - 1] = { ...history[history.length - 1], images: [b64] }
          } catch {
            pushToast('تعذّر قراءة الصورة المرفقة محلياً', 'warn')
          }
        }

        const ollamaMessages = [{ role: 'system', content: buildSystem(activeCaps) + olderContext }, ...history]
        finalText = await ollamaChat({
          model: settings.localModel,
          messages: ollamaMessages,
          temperature: settings.temperature,
          numCtx: settings.numCtx,
          signal: abortRef.current.signal,
          onToken: settings.dataSaver ? undefined : (piece) => {
            if (cancelRef.current) return
            appendAssistant(convId, assistantMsg.id, piece)
          },
          onThinking: (piece) => {
            if (cancelRef.current || settings.showThinking === false) return
            appendThinking(convId, assistantMsg.id, piece)
          },
        })
        if (compareMode && !cancelRef.current) {
          const alt = (ollama.models || []).map((mm) => mm?.name || mm).find((name) => name && name !== settings.localModel)
          if (alt) {
            try {
              const altText = await ollamaChat({ model: alt, messages: ollamaMessages, temperature: settings.temperature, numCtx: settings.numCtx, signal: abortRef.current.signal })
              if (altText && !cancelRef.current) {
                finalText = `${finalText}\n\n---\n### نموذج بديل للمقارنة: ${alt}\n\n${altText}`
                appendAssistant(convId, assistantMsg.id, `\n\n---\n### نموذج بديل للمقارنة: ${alt}\n\n${altText}`)
              }
            } catch { /* المقارنة اختيارية */ }
          }
        }
        setStage(convId, assistantMsg.id, STAGE_LABEL.think, 'done')
        if (cancelRef.current) {
          mutate((prev) => {
            const m = prev.find((x) => x.id === assistantMsg.id)
            return prev.map((x) => (x.id === assistantMsg.id ? { ...x, streaming: false, content: `${m?.content || ''}\n\n_(تم الإيقاف)_` } : x))
          })
        } else {
          patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
        }
      } else {
        // نفس سقف المحلي: آخر 18 رسالة + ملخص مضغوط للأقدم، وقصّ إجمالي
        // آمن تحت حد الخادم (64 ألف حرف) — الفرع السحابي سابقًا أرسل كل
        // المحادثة الخام فانكسر عند ~52KB برسالة MESSAGE_LIMIT.
        const allHistory = nextMessages
          .filter((m) => m.id !== assistantMsg.id)
          .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content && String(m.content).trim())
        const olderContext = allHistory.length > 18
          ? `\n\n[ملخص سياق قديم مضغوط — رسائل سابقة مختصرة]\n${allHistory.slice(0, -18).slice(-12).map((m) => `${m.role === 'user' ? 'المستخدم' : 'المساعد'}: ${String(m.content).slice(0, 220)}`).join('\n')}`
          : ''
        const history = allHistory.slice(-18).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }))
        // قصّ كل رسالة قديمة بلا مساس بالأخيرة (التي تحمل الطلب الحالي + أدلة الويب)
        for (let i = 0; i < history.length - 1; i += 1) {
          if (history[i].content.length > 4000) history[i] = { ...history[i], content: `${String(history[i].content).slice(0, 4000)}…[اقتُطع]` }
        }
        if (history.length && history[history.length - 1].role === 'user') {
          const trimmedNotes = notes ? cleanWebNotesForProvider(notes).slice(0, 9000) : ''
          const extra = trimmedNotes ? `\n\n[معلومات حديثة من الويب — اعتمدها كمصدر موثوق واذكر تاريخها. أجب عن كل جزء من سؤال المستخدم من المصادر المرفقة؛ إن غاب جزء عن المصادر فاذكر ذلك صراحة ولا تخترع رقمًا، وإن وُجدت المعلومة في مصدر ما فاستخدمها واذكر مصدرها]\n${trimmedNotes}` : ''
          history[history.length - 1] = { ...history[history.length - 1], content: (fullPrompt + extra).slice(0, 14000) }
        }

        if (imageAtts.length) {
          setStage(convId, assistantMsg.id, STAGE_LABEL.vision, 'active')
          const vision = await cloudVision({
            prompt: `${fullPrompt}\n\n(صورة مرفقة من المستخدم — حلّلها بدقة ثم أجب)`,
            imageUrls: imageAtts.map((a) => a.url),
          })
          throwIfStopped()
          setStage(convId, assistantMsg.id, STAGE_LABEL.vision, 'done')
          finalText = vision
          patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
        } else {
          setStage(convId, assistantMsg.id, STAGE_LABEL.think, 'active')
          finalText = settings.provider === 'cloudkey'
            ? await keyedCloudChat({
              provider: settings.cloudProvider,
              model: settings.cloudModel,
              system: buildSystem(activeCaps) + olderContext,
              messages: history,
              signal: abortRef.current.signal,
              grounding: !!settings.googleGrounding,
            })
            : await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: buildSystem(activeCaps) + olderContext, messages: history, profile: settings.cloudProfile, onToken: () => {}, signal: abortRef.current.signal, grounding: !!settings.googleGrounding })
          setStage(convId, assistantMsg.id, STAGE_LABEL.think, 'done')
          if (cancelRef.current) {
            const partial = messagesRef.current.find((m) => m.id === assistantMsg.id)?.content || ''
            patchAssistant(convId, assistantMsg.id, { content: `${partial}${partial ? '\n\n' : ''}_(تم الإيقاف)_`, streaming: false })
          } else {
            const chunk = Math.max(18, Math.ceil(finalText.length / 70))
            for (let i = 0; i < finalText.length; i += chunk) {
              if (cancelRef.current) break
              appendAssistant(convId, assistantMsg.id, finalText.slice(i, i + chunk))
              // eslint-disable-next-line no-await-in-loop
              await new Promise((r) => setTimeout(r, 10))
            }
            if (cancelRef.current) {
              const partial = messagesRef.current.find((m) => m.id === assistantMsg.id)?.content || ''
              patchAssistant(convId, assistantMsg.id, { content: `${partial}${partial ? '\n\n' : ''}_(تم الإيقاف)_`, streaming: false })
            } else {
              patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
            }
          }
        }
      }

      patchAssistant(convId, assistantMsg.id, {
        ms: Date.now() - startedAt,
        model: settings.provider === 'local'
          ? (settings.localModel || 'local')
          : (settings.cloudModel || 'cloud'),
        provider: settings.provider,
      })
      /* إثراء بصري: صور حقيقية من الويب عن موضوع السؤال (لا كلام فقط) */
      if (!localToolText && !directResult && !isImageMode && !atts.length && finalText && !cancelRef.current && shouldShowImages(typed)) {
        try {
          const topic = extractImageTopic(typed)
          if (topic) {
            const imgs = await fetchTopicImages(topic, 3)
            if (imgs.length && !finalText.includes('![')) {
              finalText = `${finalText}\n\n### 📷 صور توضيحية عن «${topic}» من الويب\n\n${imgs.map((im) => `![${im.title || topic}](${im.url})`).join('\n')}`
              patchAssistant(convId, assistantMsg.id, { content: finalText, streaming: false })
            }
          }
        } catch { /* الإثراء البصري اختياري */ }
      }
      if (settings.autoSpeak && finalText && !isImageMode && !cancelRef.current) say(finalText)
    } catch (err) {
      activityStatus = 'error'
      /* سلسلة الاحتياط: إن فشل النموذج المحلي أكمل الرد سحابياً بدل إظهار خطأ */
      let recovered = ''
      let fallbackDeclined = false
      const canFallback = settings.provider === 'local' && settings.fallbackToCloud === true && !!settings.cloudModel && !isImageMode && !cancelRef.current && !abortRef.current?.signal?.aborted
      if (canFallback) {
        try {
          if (!confirmCloudTransfer(atts, true)) {
            fallbackDeclined = true
            throw Object.assign(new Error('رفض المستخدم الإرسال السحابي الاحتياطي'), { consentDeclined: true })
          }
          if (cancelRef.current || abortRef.current?.signal?.aborted) throw Object.assign(new Error('تم الإيقاف'), { name: 'AbortError' })
          setStage(convId, assistantMsg.id, 'احتياطي سحابي', 'active')
          const hist = nextMessages
            .filter((m) => m.id !== assistantMsg.id)
            .map((m) => ({ role: m.role, content: m.content }))
            .filter((m) => m.content && m.content.trim())
          if (hist.length) hist[hist.length - 1] = { ...hist[hist.length - 1], content: fullPrompt }
          recovered = await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: buildSystem(activeCaps), messages: hist, profile: settings.cloudProfile, signal: abortRef.current.signal })
          if (cancelRef.current || abortRef.current?.signal?.aborted) recovered = ''
          setStage(convId, assistantMsg.id, 'احتياطي سحابي', 'done')
        } catch (fallbackError) {
          if (fallbackError?.consentDeclined) setStage(convId, assistantMsg.id, 'احتياطي سحابي', 'fail')
          recovered = ''
        }
      }

      if (cancelRef.current || abortRef.current?.signal?.aborted) {
        activityStatus = 'info'
        const partial = messagesRef.current.find((m) => m.id === assistantMsg.id)?.content || ''
        patchAssistant(convId, assistantMsg.id, { content: `${partial}${partial ? '\n\n' : ''}_(تم الإيقاف)_`, streaming: false })
      } else if (recovered) {
        activityStatus = 'success'
        const note = `> أُكمل الرد عبر المحرّك السحابي لأن النموذج المحلي لم يستجب (${err?.message || 'خطأ'}).\n\n`
        finalText = note + recovered
        patchAssistant(convId, assistantMsg.id, {
          content: finalText, streaming: false, model: 'cloud-fallback', provider: 'cloud', ms: Date.now() - startedAt,
        })
        pushToast('فشل النموذج المحلي — أُكمل الرد عبر السحابة بعد موافقتك', 'warn')
      } else {
        const hint = err?.hint ? `\n\n**كيف تحلّها:** ${err.hint}` : ''
        const msg = fallbackDeclined
          ? 'تعذّر إكمال الرد محلياً. لم يُرسل الطلب إلى السحابة لأنك لم توافق على الاحتياط السحابي.'
          : isImageMode
          ? `تعذّر توليد الصورة من خدمة الصور المحددة.\n\n**السبب:** ${err?.message || 'الخدمة غير متاحة'}`
          : settings.provider === 'local'
          ? `تعذّر إكمال الرد من Ollama.\n\n**السبب:** ${err?.message || 'خطأ غير معروف'}${hint}`
          : `تعذّر إكمال الرد السحابي.\n\n**السبب:** ${err?.say || err?.message || 'خطأ غير معروف'}`
        patchAssistant(convId, assistantMsg.id, { content: msg, streaming: false, error: true })
        finalText = msg
      }
    } finally {
      setBusy(false)
      if (activityStatus === 'success' && finalText && !cancelRef.current) {
        const sugg = []
        if (/طقس|الجو/.test(finalText)) sugg.push('وما حالة الطقس غدًا؟')
        if (/سعر|دولار|عملة/.test(finalText)) sugg.push('وما سعر اليورو اليوم؟')
        if (/```/.test(finalText)) sugg.push('اشرح لي هذا الكود سطرًا سطرًا')
        sugg.push('لخّص الرد السابق في 3 نقاط', 'أعطِ مثالًا عمليًا إضافيًا', 'تابع: ماذا بعد؟')
        setFollowUps([...new Set(sugg)].slice(0, 3))
      } else {
        setFollowUps([])
      }
      abortRef.current = null
      /* تحرير النموذج من الذاكرة بعد الرد (توفير رام) */
      if (settings.autoUnloadAfter && settings.provider === 'local' && settings.localModel) {
        ollamaUnload(settings.localModel).catch(() => {})
      }
      const finalMessages = messagesRef.current.map((m) => ({ ...m, streaming: false }))
      recordActivity({ title: 'انتهى ردّ المحادثة', area: 'المحادثة', status: cancelRef.current ? 'info' : activityStatus, detail: cancelRef.current ? 'أُوقف الطلب' : activityStatus === 'error' ? 'تعذّر الإكمال' : 'اكتمل' })
      const patch = { messages: finalMessages }
      if (isNewConversation) {
        const cleaned = typed.split('\n')[0].replace(/^(مرحبًا|مرحبا|هاي|اهلا|أهلا|hi|hello|hey|سلام)[\s!،.]*/i, '').replace(/[?؟!.]+\s*$/, '').trim()
        patch.title = cleaned.length > 48 ? cleaned.slice(0, 48).replace(/\s+\S*$/, '') : (cleaned || typed.slice(0, 48))
      }
      updateConversation(convId, patch)
    }
  }

  const stop = () => {
    cancelRef.current = true
    try { abortRef.current?.abort() } catch { /* ignore */ }
  }

  const regenerate = () => {
    if (busy) return
    const list = [...messages]
    let lastUser = -1
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role === 'user') { lastUser = i; break }
    }
    if (lastUser === -1) return
    const text = list[lastUser].content
    const previousAttachments = list[lastUser].attachments || []
    const trimmed = list.slice(0, lastUser)
    messagesRef.current = trimmed
    setMessages(trimmed)
    if (activeId) updateConversation(activeId, { messages: trimmed })
    send(text, undefined, previousAttachments)
  }

  const regenerateFrom = (m) => {
    if (busy) return
    const idx = messages.findIndex((x) => x.id === m.id)
    if (idx === -1) return
    let ui = idx
    while (ui > 0 && messages[ui].role !== 'user') ui -= 1
    const text = messages[ui]?.content || ''
    if (!text) return
    const previousAttachments = messages[ui].attachments || []
    const trimmed = messages.slice(0, ui)
    messagesRef.current = trimmed
    setMessages(trimmed)
    if (activeId) updateConversation(activeId, { messages: trimmed })
    send(text, undefined, previousAttachments)
  }

  const togglePin = (m) => {
    const next = messages.map((x) => (x.id === m.id ? { ...x, pinned: !x.pinned } : x))
    messagesRef.current = next
    setMessages(next)
    if (activeId) updateConversation(activeId, { messages: next })
    pushToast(m.pinned ? 'أُلغي تثبيت الرسالة' : 'ثُبّتت الرسالة أعلى المحادثة', 'ok')
  }

  const shareAsImage = async (m) => {
    try {
      const canvas = document.createElement('canvas')
      const W = 1000
      const font = '28px Tahoma, Arial'
      const probe = canvas.getContext('2d')
      probe.font = font
      const words = String(m.content || '').replace(/[#`*_>]/g, '').split(/\s+/).filter(Boolean)
      const lines = []
      let line = ''
      for (const w of words) {
        const test = line ? `${line} ${w}` : w
        if (probe.measureText(test).width > W - 80 && line) { lines.push(line); line = w } else line = test
      }
      if (line) lines.push(line)
      const shown = lines.slice(0, 28)
      canvas.width = W
      canvas.height = 140 + shown.length * 40
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, canvas.height)
      ctx.fillStyle = '#34d399'
      ctx.font = 'bold 30px Tahoma, Arial'
      ctx.fillText('AIOS', 40, 52)
      ctx.fillStyle = '#f1f5f9'
      ctx.font = font
      shown.forEach((l, i) => ctx.fillText(l, 40, 110 + i * 40))
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'))
      if (blob) { await saveBlobFile(blob, 'aios-reply.png'); pushToast('نُزّل مقتطف الرد كصورة', 'ok') }
    } catch { pushToast('تعذّر إنشاء الصورة', 'warn') }
  }

  const startEdit = (m) => {
    setEditingId(m.id)
    setEditText(m.content)
  }

  const commitEdit = (m) => {
    const idx = messages.findIndex((x) => x.id === m.id)
    const text = editText.trim()
    setEditingId(null)
    if (!text || idx === -1) return
    const trimmed = messages.slice(0, idx)
    const previousAttachments = m.attachments || []
    messagesRef.current = trimmed
    setMessages(trimmed)
    if (activeId) updateConversation(activeId, { messages: trimmed })
    send(text, undefined, previousAttachments)
  }

  const fork = (m) => {
    const idx = messages.findIndex((x) => x.id === m.id)
    if (idx === -1) return
    const slice = messages.slice(0, idx + 1)
    createConversation({ title: `${conv?.title || 'محادثة'} — فرع`, messages: slice })
    pushToast('تم إنشاء فرع جديد من هذه النقطة', 'ok')
  }

  const saveLesson = async (m) => {
    const idx = messages.findIndex((x) => x.id === m.id)
    const question = [...messages.slice(0, idx)].reverse().find((x) => x.role === 'user')?.content || ''
    if (!feedbackText.trim()) { pushToast('اكتب ما كان الخطأ أولاً', 'warn'); return }
    const ok = await addLesson({
      mistake: question.slice(0, 200),
      lesson: feedbackText.trim(),
      source: 'feedback',
    })
    setFeedbackFor(null)
    setFeedbackText('')
    pushToast(ok ? 'حُفظ الدرس — سأطبّقه في كل رد قادم' : 'تعذّر حفظ الدرس', ok ? 'ok' : 'error')
  }

  const startMic = () => {
    if (recognition.listening) { recognition.stop(); return }
    recognition.start(({ final }) => {
      if (final) setDraft((d) => `${d} ${final}`.trim())
    })
  }

  useEffect(() => {
    if (!voiceMode || busy) return undefined
    const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant' && m.content && !m.streaming)
    if (last?.content) say(last.content)
    const t = setTimeout(() => {
      if (!recognition.listening) recognition.start(({ final }) => {
        if (!final) return
        const txt = String(final).trim()
        if (!txt) return
        const navMatch = txt.match(/^(?:اذهب إلى|انتقل إلى|افتح)\s+(.+)$/)
        if (navMatch) {
          const routes = { 'لوحة القيادة': '/dashboard', 'الرئيسية': '/dashboard', 'المحادثة': '/chat', 'محرك البحث': '/search', 'البحث': '/search', 'التطبيقات': '/builder', 'الاستوديو': '/builder', 'التعليم': '/chat', 'الكمبيوتر': '/pc', 'الحاسوب': '/pc', 'النماذج': '/models', 'الأدوات': '/chat', 'الإعدادات': '/settings' }
          const hit = Object.entries(routes).find(([k]) => navMatch[1].includes(k))
          if (hit) { navigate(hit[1]); pushToast(`انتقال صوتي: ${hit[0]}`, 'ok'); return }
        }
        if (/^(توقف|اسكت|صمت)$/.test(txt)) { stopSpeak(); recognition.stop(); return }
        send(txt)
      })
    }, 900)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceMode, busy])

  const runSlash = (s) => {
    setCapabilityId(s.cap)
    setDraft('')
    pushToast(`وضع ${s.label} مفعّل — اكتب طلبك`, 'info')
  }

  /* الاتصال والطابور دون اتصال + استيراد رابط مشاركة + ملفات مسقطة من أي مكان */
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [queueCount, setQueueCount] = useState(() => loadOfflineQueue().length)
  useEffect(() => {
    const on = () => setIsOnline(true)
    const off = () => setIsOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!navigator.onLine || busyRef.current || !sendRef.current || !user) return
      const next = loadOfflineQueue()[0]
      if (!next) { setQueueCount(0); return }
      dequeueOffline()
      setQueueCount(loadOfflineQueue().length)
      pushToast('عاد الاتصال — تُرسل الرسائل المحفوظة الآن', 'info')
      sendRef.current(next.text)
      window.setTimeout(() => {
        const landed = (messagesRef.current || []).some((m) => m.role === 'user' && String(m.content || '').trim() === String(next.text || '').trim())
        if (!landed) {
          enqueueOffline(next.text)
          setQueueCount(loadOfflineQueue().length)
        }
      }, 2500)
    }, 4000)
    return () => window.clearInterval(id)
  }, [user])
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const m = window.location.hash.match(/[?&]shared=([^&]+)/)
      if (!m) return
      try {
        const payload = await decodeSharePayload(decodeURIComponent(m[1]))
        const clean = (Array.isArray(payload?.messages) ? payload.messages : []).map((mm, idx) => ({
          id: `sh_${Date.now()}_${idx}`,
          role: mm.role === 'user' ? 'user' : 'assistant',
          content: String(mm.content || ''),
          ...(Array.isArray(mm.attachments) ? { attachments: mm.attachments.filter((a) => a && typeof a.url === 'string').map((a) => ({ kind: a.kind || 'image', name: a.name || 'مرفق', url: a.url, size: a.size })) } : {}),
        })).filter((mm) => mm.content || mm.attachments?.length)
        if (!clean.length) throw new Error('empty')
        const nid = createConversation({ title: String(payload.title || 'محادثة مشاركة').slice(0, 80), messages: clean })
        if (nid && !cancelled) setActiveId(nid)
        try { window.history.replaceState(null, '', '#/chat') } catch { /* ignore */ }
        if (!cancelled) pushToast('فُتحت المحادثة المشاركة', 'ok')
      } catch {
        if (!cancelled) pushToast('رابط المشاركة غير صالح أو تالف', 'warn')
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!droppedFiles?.length) return
    handleFiles(droppedFiles)
    onDroppedHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [droppedFiles])

  const slashQuery = draft.startsWith('/') && !draft.includes('\n') ? draft.slice(1).trim() : null
  const slashItems = slashQuery === null ? [] : SLASH_COMMANDS.filter((c) => !slashQuery || c.cmd.includes(`/${slashQuery}`) || c.label.includes(slashQuery))

  const showWelcome = messages.length === 0

  return (
    <div
      className="h-full flex flex-col min-h-0 relative"
      onDragOver={(e) => { e.preventDefault(); if (!dragging) setDragging(true) }}
      onDragLeave={(e) => { if (e.currentTarget.contains(e.relatedTarget)) return; setDragging(false) }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files)
      }}
    >
      <LoginRequiredModal open={loginOpen} onClose={() => setLoginOpen(false)} pushToast={pushToast} />
      <ChatBoosters
        onQuickSend={(t) => {
          if (busyRef.current) { pushToast('انتظر اكتمال الرد الحالي أولًا', 'warn'); return }
          send(t)
        }}
        onInsertDraft={(t) => {
          setDraft(t)
          requestAnimationFrame(() => {
            const ta = [...document.querySelectorAll('textarea')].filter((x) => x.offsetParent !== null).pop()
            ta?.focus()
          })
        }}
      />
      {dragging && (
        <div className="absolute inset-0 z-20 bg-indigo-500/10 border-2 border-dashed border-indigo-400/50 rounded-2xl m-2 flex items-center justify-center pointer-events-none backdrop-blur-sm">
          <div className="text-center">
            <Icon name="UploadCloud" size={26} className="mx-auto text-indigo-700 mb-1.5" />
            <p className="text-[12px] font-semibold text-indigo-700">أفلت الملفات هنا لإرفاقها</p>
          </div>
        </div>
      )}

      {/* الرسائل */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto scroll-thin">
        {showWelcome ? (
          <div className="max-w-3xl mx-auto px-4 md:px-6 py-6 md:py-12">
            <div className="anim-fade-up">
              <div className="relative overflow-hidden rounded-3xl border border-black/[0.08] mb-3">
                <img
                  src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=70"
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover opacity-40"
                  onError={(e) => { e.currentTarget.style.display = 'none' }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#f8f9fa] via-[#f8f9fa]/85 to-[#f8f9fa]/35" />
                <div className="relative p-4 md:p-6">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="w-10 h-10 rounded-2xl grad-primary flex items-center justify-center shadow-[0_12px_30px_-12px_rgba(99,102,241,.9)]">
                      <Icon name="Zap" size={19} className="text-slate-900" strokeWidth={2.4} />
                    </span>
                    <span className="text-[10px] tracking-widest text-indigo-700/80 font-bold uppercase ltr">AI Operating System</span>
                  </div>
                  <h1 className="text-lg md:text-2xl font-extrabold text-slate-900 leading-tight">اسأل فقط — والباقي علينا</h1>
                  <p className="text-[11.5px] md:text-[12.5px] text-slate-700/90 mt-1.5 max-w-lg leading-relaxed">
                    اكتب هدفك بطريقتك؛ ستختار المحادثة القدرات المناسبة وتدمجها في سير عمل واحد، مثل البحث والتلخيص أو الترجمة والتدقيق.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 mt-3 mb-4">                <span className={`flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-lg border ${localReady ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-700' : 'border-black/10 bg-black/[0.05] text-slate-500'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${localReady ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                  {localReady ? `${ollama.models.length} نموذج محلي` : 'Ollama غير متصل'}
                </span>
                <span className="flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-lg border border-sky-400/25 bg-sky-400/10 text-sky-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400" /> المحرّك السحابي
                </span>
                <span className={`flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-lg border ${settings.webSearch ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-700' : 'border-black/10 text-slate-500'}`}>
                  <Icon name="Globe" size={10} /> {settings.webSearch ? 'بحث ويب فعّال' : 'بحث ويب متوقف'}
                </span>
                <span className="flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-lg border border-violet-400/25 bg-violet-400/10 text-violet-700">
                  <Icon name="Brain" size={10} /> {lessons.length ? `${lessons.length} درس محفوظ` : 'يتعلّم من أخطائه'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SUGGESTIONS.map((s, i) => (
                  <button
                    key={s.title}
                    onClick={() => { if (s.cap) setCapabilityId(s.cap); send(s.text, s.cap) }}
                    className="group text-right p-3 rounded-2xl glass-soft glass-hover anim-fade-up"
                    style={{ animationDelay: `${80 + i * 70}ms` }}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-400/20 flex items-center justify-center text-indigo-700 group-hover:bg-indigo-500/25 transition-colors">
                        <Icon name={s.icon} size={13} />
                      </span>
                      <span className="text-[12px] font-bold text-slate-900">{s.title}</span>
                      <Icon name="ChevronLeft" size={12} className="ms-auto text-slate-600 group-hover:text-indigo-700 transition-colors" />
                    </div>
                    <p className="text-[10.5px] text-slate-500 leading-relaxed">{s.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto px-3 md:px-6 py-4 space-y-4">
            {messages.map((m, mi) => (
              <div key={m.id} data-msg={m.id} className={`anim-fade-up ${msgFilter !== 'all' && m.role !== msgFilter ? 'hidden' : ''} ${findMatches[findIdx] === mi ? 'rounded-2xl ring-2 ring-amber-300/70 ring-offset-2 ring-offset-[#f8f9fa]' : ''} ${selectMode ? 'relative' : ''}`}>
                {selectMode && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds((prev) => { const next = new Set(prev); if (next.has(m.id)) next.delete(m.id); else next.add(m.id); return next })}
                    aria-pressed={selectedIds.has(m.id)}
                    aria-label={selectedIds.has(m.id) ? 'إلغاء تحديد الرسالة' : 'تحديد الرسالة للتصدير'}
                    className={`absolute -top-1.5 start-1 z-10 flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-black ${selectedIds.has(m.id) ? 'bg-amber-400 border-amber-300 text-[#451a03]' : 'bg-[#ffffff] border-black/15 text-slate-500'}`}
                  >
                    {selectedIds.has(m.id) ? '✓' : ''}
                  </button>
                )}
                {m.role === 'user' ? (
                  <div className="flex justify-start">
                    <div className="max-w-[88%] rounded-2xl rounded-tr-md bg-indigo-500/[0.14] border border-indigo-400/20 px-3.5 py-2.5">
                      {editingId === m.id ? (
                        <div>
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={3}
                            className="w-full bg-slate-100 rounded-lg p-2 text-[13px] text-slate-900 outline-none resize-none scroll-thin"
                          />
                          <div className="flex gap-1.5 mt-1.5 justify-end">
                            <button onClick={() => setEditingId(null)} className="px-2 py-1 rounded-lg text-[10.5px] text-slate-500 hover:bg-black/[0.06]">إلغاء</button>
                            <button onClick={() => commitEdit(m)} className="px-2 py-1 rounded-lg text-[10.5px] text-slate-900 btn-primary">أعد الإرسال</button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[13.5px] text-slate-900 leading-relaxed whitespace-pre-wrap">{m.content}</p>
                      )}
                      {!!m.attachments?.length && (
                        <div className="mt-2 space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            {m.attachments.map((a, i) => (
                              <span key={i} className="flex items-center gap-1 text-[10px] text-indigo-700 bg-indigo-500/15 border border-indigo-400/20 px-1.5 py-0.5 rounded-md">
                                <Icon name={a.kind === 'image' ? 'Image' : a.kind === 'video' ? 'Film' : 'FileText'} size={10} /> {a.name || 'مرفق'}{a.size ? ` · ${(a.size / (1024 * 1024)).toFixed(1)} MB` : ''}
                              </span>
                            ))}
                          </div>
                          {m.attachments.filter((a) => a.kind === 'video' && a.url).map((a, i) => (
                            <video key={`v-${i}`} src={a.url} controls playsInline preload="metadata" className="w-full max-w-sm rounded-xl bg-black" aria-label={`فيديو مرفق: ${a.name || ''}`} />
                          ))}
                          {m.attachments.filter((a) => a.kind === 'image' && a.url).map((a, i) => (
                            <img key={`i-${i}`} src={a.url} alt={a.name || 'صورة مرفقة'} className="max-w-sm rounded-xl" />
                          ))}
                        </div>
                      )}
                      {!busy && editingId !== m.id && (
                        <div className="flex justify-end mt-1 -mb-0.5">
                          <button
                            onClick={() => startEdit(m)}
                            className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-black/[0.06]"
                            title="تعديل وإعادة الإرسال"
                          >
                            <Icon name="Pencil" size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2.5">
                    <span className={`w-7 h-7 rounded-xl shrink-0 flex items-center justify-center mt-0.5 ${m.error ? 'bg-rose-500/20 border border-rose-400/30' : 'grad-primary'} shadow-lg shadow-indigo-950/40`}>
                      <Icon name={m.error ? 'AlertTriangle' : 'Zap'} size={13} className="text-slate-900" strokeWidth={2.4} />
                    </span>
                    <div className="min-w-0 flex-1">
                      {/* القدرات تعمل صامتًا في الخلفية ولا تُعرض في المحادثة */}
                      {!!m.stages?.length && (m.streaming || m.stages.some((s) => s.status === 'fail')) && (
                        <div className="flex flex-wrap gap-1 mb-1.5" role="status" aria-live="polite">
                          {m.stages.map((s) => (
                            <span
                              key={s.label}
                              className={`flex items-center gap-1 text-[9.5px] px-1.5 py-0.5 rounded-md border ${
                                s.status === 'done' ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-700'
                                  : s.status === 'fail' ? 'border-amber-400/25 bg-amber-400/10 text-amber-700'
                                    : 'border-indigo-400/25 bg-indigo-400/10 text-indigo-700'
                              }`}
                            >
                              <Icon
                                name={s.status === 'done' ? 'Check' : s.status === 'fail' ? 'AlertTriangle' : 'Loader2'}
                                size={9}
                                className={s.status === 'active' ? 'animate-spin' : ''}
                              />
                              {s.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {!!m.thinking && settings.showThinking !== false && (
                        <ThinkingPanel text={m.thinking} streaming={!!m.streaming} />
                      )}

                      {!!m.searchThoughts?.length && settings.showThinking !== false && (
                        <div className="mb-2 rounded-xl border border-sky-400/20 bg-sky-500/[0.06] overflow-hidden">
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5">
                            <Icon name="Search" size={12} className="text-sky-700" />
                            <span className="text-[10.5px] font-semibold text-sky-700">تفكير البحث</span>
                            <span className="text-[9px] text-sky-700/60">{m.searchThoughts.length} خطوة</span>
                          </div>
                          <ul className="px-2.5 pb-2 space-y-0.5">
                            {m.searchThoughts.slice(-8).map((t, i) => (
                              <li key={i} className="text-[10px] leading-relaxed text-sky-700/80 flex items-start gap-1.5">
                                <span className="text-sky-600/70 mt-0.5">•</span>
                                <span dir="auto" className="min-w-0 break-words">{t}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {!!m.searchWarning && (
                        <p className="mt-1.5 text-[10.5px] text-amber-700" role="status" aria-live="polite">{m.searchWarning}</p>
                      )}

                      {m.content ? (
                        <div className={m.error ? 'text-rose-600' : ''}>
                          <Markdown text={m.content} streaming={!!m.streaming} />
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 py-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '140ms' }} />
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '280ms' }} />
                          <span className="text-[10.5px] text-slate-500 ms-1" role="status" aria-live="polite">
                            {settings.provider === 'local' ? `${settings.localModel} يفكّر…` : 'المحرّك السحابي يفكّر…'}
                          </span>
                        </div>
                      )}

                      {!!m.images?.length && (
                        <div className="mt-2.5 space-y-2">
                          {m.images.map((url, i) => (
                            <div key={i} className="rounded-2xl overflow-hidden border border-black/10 max-w-md group relative">
                              <img
                                src={url}
                                alt={m.content?.slice(0, 40) || 'صورة مولّدة'}
                                className="w-full block"
                                loading="lazy"
                                onError={(e) => { e.currentTarget.style.minHeight = '120px'; e.currentTarget.style.background = '#ffffff' }}
                              />
                              <button
                                onClick={async () => {
                                  const ok = await saveGeneratedImage(url, `ai-image-${Date.now()}.png`)
                                  pushToast(ok ? 'تم حفظ الصورة' : 'افتح الصورة واضغط مطولاً لحفظها', ok ? 'ok' : 'warn')
                                }}
                                className="absolute bottom-2 left-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/65 backdrop-blur text-white text-[11px] font-semibold hover:bg-black/80 transition-colors"
                              >
                                <Icon name="Download" size={12} /> تحميل
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {!!m.sources?.length && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span className="text-[9.5px] text-slate-500 flex items-center gap-1"><Icon name="Link2" size={10} /> المصادر:</span>
                          {m.sources.map((s) => (
                            <a
                              key={s.url}
                              href={s.url}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="text-[9.5px] px-1.5 py-0.5 rounded-md border border-black/10 bg-black/[0.05] text-sky-700 hover:bg-sky-400/10 ltr"
                              dir="ltr"
                            >
                              {s.host}
                            </a>
                          ))}
                        </div>
                      )}

                      {!m.streaming && m.content && (
                        <div className="flex items-center gap-0.5 mt-1.5 -ms-1.5 flex-wrap">
                          <button
                            onClick={() => { navigator.clipboard.writeText(m.content); pushToast('تم نسخ الرد', 'ok') }}
                            className="p-2.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05] transition-colors"
                            title="نسخ"
                            aria-label="نسخ الرد"
                          >
                            <Icon name="Copy" size={12.5} />
                          </button>
                          <button
                            onClick={() => (speaking ? stopSpeak() : say(m.content))}
                            className={`p-1.5 rounded-lg transition-colors ${speaking ? 'text-sky-700 bg-sky-400/10' : 'text-slate-500 hover:text-slate-800 hover:bg-black/[0.05]'}`}
                            title="قراءة صوتية"
                            aria-label={speaking ? 'إيقاف القراءة الصوتية' : 'قراءة الرد صوتياً'}
                            aria-pressed={speaking}
                          >
                            <Icon name={speaking ? 'VolumeX' : 'Volume2'} size={12.5} />
                          </button>
                          {!m.error && (
                            <>
                              <button
                                onClick={() => regenerateFrom(m)}
                                className="p-2.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05] transition-colors"
                                title="إعادة التوليد من سؤال هذه الرسالة"
                              >
                                <Icon name="RotateCcw" size={12.5} />
                              </button>
                            </>
                          )}
                          <span className="text-[9px] text-slate-600 ms-1 ltr" dir="ltr">
                            {settings.provider === 'local' ? (settings.localModel || 'local') : 'cloud'}
                            {m.ms ? ` · ${(m.ms / 1000).toFixed(1)}s` : ''}
                            {m.content ? ` · ~${Math.round(m.content.length / 4)}t` : ''}
                          </span>

                          )}
                        </div>
                      )}

                      {feedbackFor === m.id && (
                        <div className="mt-1.5 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-2">
                          <p className="text-[10px] text-amber-700 mb-1.5 flex items-center gap-1">
                            <Icon name="Brain" size={10} /> اكتب الخطأ باختصار — سيُحفظ كدرس دائم ويُحقن في كل رد قادم
                          </p>
                          <div className="flex gap-1.5">
                            <input
                              value={feedbackText}
                              onChange={(e) => setFeedbackText(e.target.value)}
                              placeholder="مثال: استخدم مكتبة قديمة، أو تجاهل شرط المستخدم"
                              className="flex-1 bg-slate-100 rounded-lg px-2 py-1.5 text-[11px] text-slate-900 outline-none"
                              onKeyDown={(e) => { if (e.key === 'Enter') saveLesson(m) }}
                            />
                            <button onClick={() => saveLesson(m)} className="px-2.5 py-1.5 rounded-lg btn-primary text-slate-900 text-[10.5px]">حفظ</button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
            {!busy && messages.some((m) => m.role === 'user') && (
              <div className="flex justify-center pt-1">
                <button
                  onClick={regenerate}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-black/10 text-slate-500 hover:text-slate-900 hover:bg-black/[0.05] text-[10.5px]"
                >
                  <Icon name="RefreshCw" size={11} /> أعد توليد الرد الأخير
                </button>
              </div>
            )}
            {!busy && followUps.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1.5 pt-1" aria-label="اقتراحات متابعة">
                {followUps.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-indigo-300/25 bg-indigo-500/[0.08] px-3 py-1.5 text-[10.5px] font-bold text-indigo-700 transition hover:bg-indigo-500/[0.16]">
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {!!messages.length && (
        <div className="shrink-0 px-3 md:px-5 pt-2">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1" role="group" aria-label="تصفية الرسائل المعروضة">
              {[['all', 'الكل'], ['user', 'أنا'], ['assistant', 'المساعد']].map(([id, label]) => (
                <button key={id} type="button" onClick={() => setMsgFilter(id)} aria-pressed={msgFilter === id} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${msgFilter === id ? 'bg-indigo-400 text-[#1e1b4b]' : 'border border-black/10 text-slate-500 hover:text-slate-900'}`}>{label}</button>
              ))}
            </div>
            <span className="text-[9.5px] text-slate-500">{convStats.u} منك · {convStats.a} رد · ~{convStats.tokens.toLocaleString('en-US')} رمز تقديري</span>
            <span className="ms-auto flex items-center gap-1.5">
              <button type="button" onClick={() => { setSelectMode((v) => !v); setSelectedIds(new Set()) }} aria-pressed={selectMode} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${selectMode ? 'bg-amber-400 text-[#451a03]' : 'border border-black/10 text-slate-700 hover:bg-black/[0.05]'}`}>
                <Icon name="CheckSquare" size={10} /> تحديد رسائل
              </button>
              <button type="button" onClick={aiTitle} className="inline-flex items-center gap-1 rounded-full border border-black/10 px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-black/[0.05]">
                <Icon name="Sparkles" size={10} /> سمِّ المحادثة بالذكاء
              </button>
            </span>
          </div>
          {selectMode && (
            <div className="mx-auto mt-1.5 flex max-w-3xl items-center gap-1.5 rounded-xl border border-amber-300/25 bg-amber-400/[0.06] px-2.5 py-1.5">
              <span className="text-[10.5px] font-bold text-amber-700">{selectedIds.size} رسالة محددة</span>
              <button type="button" disabled={!selectedIds.size} onClick={exportSelectedMD} className="rounded-lg bg-amber-400 px-2.5 py-1 text-[10.5px] font-extrabold text-[#451a03] disabled:opacity-40 inline-flex items-center gap-1"><Icon name="Download" size={10} /> تصدير المحدد Markdown</button>
              <button type="button" onClick={() => { setSelectMode(false); setSelectedIds(new Set()) }} className="ms-auto text-[10.5px] font-bold text-slate-700 hover:text-slate-900">إلغاء التحديد</button>
            </div>
          )}
        </div>
      )}

      {findOpen && (
        <div className="shrink-0 px-3 md:px-5 pt-2" role="search">
          <div className="mx-auto flex max-w-3xl items-center gap-1.5 rounded-xl border border-amber-300/25 bg-amber-400/[0.05] px-2 py-1.5">
            <Icon name="Search" size={13} className="text-amber-700 shrink-0" />
            <input
              autoFocus
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); goFind(e.shiftKey ? -1 : 1) } if (e.key === 'Escape') { setFindOpen(false); setFindQuery('') } }}
              placeholder="ابحث داخل هذه المحادثة…"
              aria-label="بحث داخل المحادثة"
              className="min-w-0 flex-1 bg-transparent outline-none text-[12px] text-slate-900 placeholder:text-slate-500"
            />
            <span className="text-[10px] font-bold text-amber-700 shrink-0" aria-live="polite">{findQuery.trim() ? (findMatches.length ? `${findIdx + 1}/${findMatches.length}` : 'لا نتائج') : ''}</span>
            <button type="button" onClick={() => goFind(-1)} disabled={!findMatches.length} aria-label="النتيجة السابقة" className="p-1 rounded-md text-slate-700 hover:bg-black/[0.05] disabled:opacity-30"><Icon name="ChevronUp" size={13} /></button>
            <button type="button" onClick={() => goFind(1)} disabled={!findMatches.length} aria-label="النتيجة التالية" className="p-1 rounded-md text-slate-700 hover:bg-black/[0.05] disabled:opacity-30"><Icon name="ChevronDown" size={13} /></button>
            <button type="button" onClick={() => { setFindOpen(false); setFindQuery('') }} aria-label="إغلاق البحث" className="p-1 rounded-md text-slate-500 hover:text-rose-600 hover:bg-black/[0.05]"><Icon name="X" size={13} /></button>
          </div>
        </div>
      )}

      {(() => {
        const pinned = messages.filter((m) => m.pinned)
        if (!pinned.length) return null
        return (
          <div className="shrink-0 px-3 md:px-5 pt-2">
            <div className="mx-auto flex max-w-3xl flex-wrap gap-1.5">
              {pinned.map((m) => (
                <button key={m.id} type="button" onClick={() => document.querySelector(`[data-msg="${m.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })} className="inline-flex max-w-[240px] items-center gap-1 truncate rounded-full border border-amber-300/25 bg-amber-400/[0.08] px-2.5 py-1 text-[10px] font-bold text-amber-700">
                  <Icon name="Pin" size={10} /> <span className="truncate">{String(m.content || '').slice(0, 40)}</span>
                </button>
              ))}
            </div>
          </div>
        )
      })()}

      {/* المرسل */}
      <div className="shrink-0 border-t border-black/[0.08] bg-[#f8f9fa]/85 backdrop-blur-xl px-3 md:px-5 pt-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+12px)]">
        <div className="max-w-3xl mx-auto relative">
          {!!slashMatches.length && (
            <div className="absolute bottom-[calc(100%+6px)] right-0 left-0 glass rounded-xl overflow-hidden anim-pop z-30">
              {slashMatches.map((s) => (
                <button
                  key={s.cmd}
                  onClick={() => runSlash(s)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-right hover:bg-black/[0.05] border-b border-black/[0.08] last:border-0"
                >
                  <Icon name={s.icon} size={12} className="text-indigo-700" />
                  <span className="text-[11.5px] font-semibold text-slate-900 ltr" dir="ltr">{s.cmd}</span>
                  <span className="text-[10.5px] text-slate-500">{s.label}</span>
                </button>
              ))}
            </div>
          )}

          {showTemplates && (
            <div className="mb-2 glass rounded-xl p-2 anim-pop" role="menu" aria-label="قوالب الأوامر الجاهزة">
              <p className="px-1 pb-1.5 text-[10px] font-bold text-slate-500">قوالب جاهزة — اضغط أي قالب لملء حقل الكتابة (يمكنك تعديله قبل الإرسال):</p>
              <div className="flex flex-wrap gap-1.5">
                {PROMPT_TEMPLATES.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => { setDraft(t.text); setShowTemplates(false) }}
                    className="rounded-full border border-indigo-300/25 bg-indigo-400/[0.08] px-2.5 py-1 text-[10.5px] font-bold text-indigo-700 hover:bg-indigo-400/[0.16]"
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!!attachments.length && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {attachments.map((a) => (
                <span key={a.id} className="flex items-center gap-1.5 text-[10.5px] text-slate-800 bg-black/[0.05] border border-black/10 px-2 py-1 rounded-lg">
                  {a.kind === 'image' ? (
                    <img src={a.url} alt="" className="w-5 h-5 rounded object-cover" />
                  ) : a.kind === 'video' ? (
                    <Icon name="Film" size={11} className="text-emerald-700" />
                  ) : (
                    <Icon name="FileText" size={11} className="text-indigo-700" />
                  )}
                  <span className="max-w-[120px] truncate">{a.name}{a.size ? ` · ${(a.size / (1024 * 1024)).toFixed(1)} MB` : ''}</span>
                  <button onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))} className="text-slate-500 hover:text-rose-600">
                    <Icon name="X" size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {recognition.error && <p className="text-[10px] text-amber-700 mb-1.5" role="alert" aria-live="assertive">تعذّر الإدخال الصوتي: {recognition.error}</p>}

          {(!isOnline || queueCount > 0) && (
            <div className="mb-1.5 flex items-center gap-2 rounded-xl border border-amber-300/25 bg-amber-400/[0.08] px-3 py-1.5 text-[11px] font-semibold text-amber-700" role="status">
              <Icon name="WifiOff" size={13} className="shrink-0" />
              <span>{!isOnline ? (queueCount ? `غير متصل — لديك ${queueCount} رسالة محفوظة ستُرسل تلقائيًا عند عودة الاتصال` : 'غير متصل — ستُحفظ رسائلك وتُرسل تلقائيًا عند عودة الاتصال') : `عاد الاتصال — جارٍ إرسال ${queueCount} رسالة محفوظة…`}</span>
            </div>
          )}

          {slashItems.length > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-1.5" role="menu" aria-label="أوامر سريعة مائلة">
              {slashItems.map((c) => (
                <button
                  key={c.cmd}
                  type="button"
                  onClick={() => {
                    setDraft(c.insert)
                    requestAnimationFrame(() => {
                      const ta = [...document.querySelectorAll('textarea')].filter((x) => x.offsetParent !== null).pop()
                      ta?.focus()
                    })
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300/25 bg-indigo-500/[0.12] px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-500/[0.22]"
                >
                  <span className="font-mono" dir="ltr">{c.cmd}</span> {c.label}
                </button>
              ))}
            </div>
          )}

          <div className="relative field rounded-[26px] px-2.5 pt-2.5 pb-2">
            {plusOpen && (
              <div className="absolute bottom-full start-2 mb-2 z-30 w-60 rounded-2xl border border-black/10 bg-[#ffffff] p-1.5 shadow-2xl" role="menu" aria-label="خيارات إضافية">
                {[
                  { icon: 'Paperclip', label: 'إرفاق صورة أو فيديو أو ملف', onClick: () => fileRef.current?.click(), disabled: uploading },
                  { icon: 'Sparkles', label: 'أدوات المحادثة', onClick: () => window.dispatchEvent(new Event('aios-open-chat-tools')) },
                  { icon: 'Search', label: 'بحث في المحادثة', onClick: () => setFindOpen((v) => !v), pressed: findOpen },
                  { icon: 'FileText', label: 'قوالب جاهزة', onClick: () => setShowTemplates((v) => !v), pressed: showTemplates },
                  { icon: 'Clock', label: 'جدولة إرسال المسودة', onClick: scheduleCurrentDraft },
                  { icon: 'Wand2', label: 'تحسين الصياغة', onClick: improveDraft, disabled: improving || !draft.trim() },
                  { icon: 'ListChecks', label: 'لخّص المحادثة الآن', onClick: () => send('لخّص محادثتنا حتى الآن: ما تم إنجازه، القرارات المهمة، وما هو قادم'), disabled: busy || !messages.length },
                  { icon: 'Download', label: 'تنزيل المحادثة Markdown', onClick: exportConversationMD, disabled: !messages.length },
                  { icon: 'Headphones', label: 'الوضع الصوتي المستمر', pressed: voiceMode, onClick: () => { const next = !voiceMode; setVoiceMode(next); if (next) pushToast('الوضع الصوتي مفعّل — تحدث وسأرد صوتيًا وأتابع الاستماع', 'ok'); else { recognition.stop(); stopSpeak() } } },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    aria-pressed={item.pressed}
                    onClick={() => { setPlusOpen(false); item.onClick() }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-right text-[12.5px] font-semibold text-slate-800 transition hover:bg-black/[0.05] disabled:opacity-40"
                  >
                    <Icon name={item.icon} size={16} className="shrink-0 text-slate-500" /> {item.label}
                  </button>
                ))}
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/*,video/webm,video/mp4,video/quicktime,.webm,.mp4,.mov,.txt,.md,.json,.csv,.js,.jsx,.ts,.tsx,.py,.html,.css,.sql,.yaml,.yml,.xml,.log"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
              aria-label="اختيار صور أو فيديو أو ملفات نصية، الحد الأقصى ثلاثة مرفقات"
            />
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.files || [])
                if (files.length) { e.preventDefault(); handleFiles(files) }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
                if (e.key === 'Escape') { if (plusOpen) setPlusOpen(false); else { setDraft(''); e.currentTarget.blur() } }
              }}
              rows={1}
              placeholder={explicitCap ? `وضع «${explicitCap.title}» مفعّل…` : 'اكتب سؤالك — سأختار الأداة المناسبة بنفسي…'}
              aria-label="اكتب رسالتك"
              className="w-full bg-transparent outline-none resize-none text-[16px] sm:text-[13.5px] text-slate-900 placeholder:text-slate-500 px-1.5 max-h-[136px] scroll-thin"
              style={{ minHeight: 36 }}
              onInput={(e) => {
                e.target.style.height = 'auto'
                e.target.style.height = `${Math.min(e.target.scrollHeight, 136)}px`
              }}
            />
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPlusOpen((v) => !v)}
                aria-expanded={plusOpen}
                aria-haspopup="menu"
                className={`p-2 rounded-full transition-colors shrink-0 ${plusOpen ? 'text-emerald-700 bg-emerald-400/15' : 'text-slate-500 hover:text-slate-800 hover:bg-black/[0.05]'}`}
                title="المزيد من الخيارات"
                aria-label="المزيد من الخيارات"
              >
                <Icon name={plusOpen ? 'X' : 'Plus'} size={18} />
              </button>
              <button
                type="button"
                onClick={startMic}
                className={`p-2 rounded-full transition-colors shrink-0 ${recognition.listening ? 'text-rose-600 bg-rose-500/15' : 'text-slate-500 hover:text-slate-800 hover:bg-black/[0.05]'}`}
                title={recognition.listening ? 'إيقاف التسجيل' : 'إدخال صوتي'}
                aria-label={recognition.listening ? 'إيقاف الإدخال الصوتي' : 'بدء الإدخال الصوتي بالعربية'}
                aria-pressed={recognition.listening}
              >
                <Icon name={recognition.listening ? 'MicOff' : 'Mic'} size={17} className={recognition.listening ? 'animate-pulse' : ''} />
              </button>
              <span className="flex-1" />
              {busy ? (
                <button type="button" onClick={stop} className="p-2.5 rounded-full bg-rose-500/20 border border-rose-400/30 text-rose-600 shrink-0" title="إيقاف" aria-label="إيقاف التوليد والبحث والاحتياط">
                  <Icon name="Square" size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => send()}
                  disabled={!draft.trim()}
                  className="btn-primary p-2.5 min-w-[42px] min-h-[42px] rounded-full text-slate-900 shrink-0 disabled:opacity-30"
                  title="إرسال"
                  aria-label="إرسال الرسالة"
                >
                  <Icon name="Send" size={16} />
                </button>
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}
