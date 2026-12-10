import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { db } from '../lib/db'
import { auth } from '../lib/auth'
import { ollamaTags, comfyPing, pcPing, configure } from '../engine'

const AppContext = createContext(null)

const DEFAULT_SETTINGS = {
  provider: 'cloudkey', // 'local' | 'cloudkey' (حُذف Manus وPollinations نهائيًا)
  cloudProvider: 'cerebras',
  cloudModel: '',
  localModel: '',
  temperature: 0.7,
  numCtx: 16384,
  webSearch: true,
  googleGrounding: false, // بحث جوجل الأصلي داخل Gemini (Grounding) — يبحث النموذج بنفسه
  aiBrowse: true, // الذكاء يتصفح بنفسه عبر Google افتراضيًا: يبحث ويفتح الصفحات ويقرؤها بنفسه
  googleCseCx: '', // معرّف Google Programmable Search (عام): نتائج Google الرسمية داخل الموقع
  autoSpeak: false,
  showThinking: true, // تفكير النموذج والبحث ظاهر افتراضيًا — يُخفى فقط بطلب صريح
  autoRoute: true,
  userName: '',
  /* عناوين الخدمات المحلية ومسار التمرير */
  ollamaHost: 'http://localhost:11434',
  comfyHost: 'http://localhost:8188',
  bridgeHost: 'http://localhost:8090',
  relayServices: false,
  /* مسار النموذج السحابي (سلوك لا مفتاح) */
  cloudProfile: 'balanced',
  /* لون التمييز */
  accent: 'blue',
  /* المظهر */
  density: 'comfortable',
  reduceMotion: false,
  highContrast: false,
  /* تقوية النماذج */
  preset: 'balanced',
  fallbackToCloud: false,
  autoUnloadAfter: false,
}

function uid() {
  try { return crypto.randomUUID() } catch { return `c_${Date.now()}_${Math.random().toString(16).slice(2)}` }
}

function trimMessages(messages) {
  let list = (messages || []).slice(-60).map((m) => ({
    ...m,
    content: typeof m.content === 'string' ? m.content.slice(0, 16000) : m.content,
  }))
  let guard = 0
  while (list.length > 2 && JSON.stringify(list).length > 82000 && guard++ < 80) list = list.slice(1)
  return list
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(() => auth.getCurrentUser())
  const [settings, setSettingsState] = useState(DEFAULT_SETTINGS)
  const [ollama, setOllama] = useState({ status: 'checking', models: [], error: '' })
  const [conversations, setConversations] = useState([])
  const [loadingConversations, setLoadingConversations] = useState(true)
  const [activeId, setActiveId] = useState(null)
  const [toasts, setToasts] = useState([])
  const [notifications, setNotifications] = useState(() => {
    try {
      const arr = JSON.parse(localStorage.getItem('aios_notifications_v1') || '[]')
      return Array.isArray(arr) ? arr.filter((n) => n && n.text).slice(0, 50) : []
    } catch { return [] }
  })
  const notificationsRef = useRef([])
  const [lessons, setLessons] = useState([])
  const [activityLog, setActivityLog] = useState(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('aios_activity_v1') || '[]')
      return Array.isArray(raw) ? raw.filter((x) => x && x.title).slice(0, 100) : []
    } catch { return [] }
  })
  const [workflows, setWorkflows] = useState([])
  const [services, setServices] = useState({ ollama: false, comfy: false, pc: false, checked: false })
  const timers = useRef({})
  const settingsTimer = useRef(null)
  const persistenceToastRef = useRef(null)
  const persistenceFailureNotified = useRef(false)
  const reportPersistenceFailure = useCallback((message) => {
    if (persistenceFailureNotified.current) return
    persistenceFailureNotified.current = true
    persistenceToastRef.current?.(message, 'error')
  }, [])

  /* اللغة والاتجاه */
  useEffect(() => {
    document.documentElement.lang = 'ar'
    document.documentElement.dir = 'rtl'
  }, [])

  /* لون التمييز — يبدّل متغيّرات الثيم فوراً */
  useEffect(() => {
    const accent = settings.accent || 'blue'
    if (accent === 'blue') delete document.documentElement.dataset.accent
    else document.documentElement.dataset.accent = accent
  }, [settings.accent])

  /* كثافة القراءة · تقليل الحركة · التباين العالي */
  useEffect(() => {
    const el = document.documentElement
    el.dataset.density = settings.density === 'compact' ? 'compact' : 'comfortable'
    el.dataset.motion = settings.reduceMotion ? 'reduced' : 'full'
    el.dataset.contrast = settings.highContrast ? 'high' : 'normal'
  }, [settings.density, settings.reduceMotion, settings.highContrast])

  /* الجلسة */
  useEffect(() => auth.onAuthChange((u) => setUser(u)), [])

  /* الإعدادات */
  useEffect(() => {
    let alive = true
    setSettingsState(DEFAULT_SETTINGS)
    ;(async () => {
      try {
        const row = await db.get('settings', 'app')
        if (alive && row) {
          const { id, createdAt, updatedAt, _createdBy, ...rest } = row
          setSettingsState((s) => {
            const merged = { ...s, ...rest }
            // ترحيل Manus/Pollinations القديمة إلى Cerebras (المزودان محذوفان نهائيًا)
            if (merged.provider === 'cloud' || merged.cloudProvider === 'pollinations') {
              merged.provider = 'cloudkey'
              merged.cloudProvider = 'cerebras'
              if (merged.cloudModel === 'openai-fast') merged.cloudModel = ''
            }
            if (!merged.cloudProvider) merged.cloudProvider = 'cerebras'
            // ترحيل لمرة واحدة: تصفح الذكاء بنفسه عبر Google صار الافتراضي
            // (القيمة false المحفوظة قبل وجود الضبط كانت هي الافتراضي نفسه)
            if (merged.aiBrowseVersion !== 1) { merged.aiBrowse = true; merged.aiBrowseVersion = 1 }
            return merged
          })
        }
      } catch { /* الإعدادات الافتراضية تكفي */ }
    })()
    return () => { alive = false }
  }, [user?.id])

  const setSettings = useCallback((patch) => {
    setSettingsState((prev) => {
      const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch }
      if (next.provider === 'cloud' || next.cloudProvider === 'pollinations') {
        next.provider = 'cloudkey'
        next.cloudProvider = 'cerebras'
        if (next.cloudModel === 'openai-fast') next.cloudModel = ''
      }
      clearTimeout(settingsTimer.current)
      settingsTimer.current = setTimeout(() => {
        db.upsert('settings', next, 'app').catch(() => {})
      }, 500)
      return next
    })
  }, [])

  /* المحادثات */
  useEffect(() => {
    let alive = true
    setConversations([])
    setActiveId(null)
    setLoadingConversations(true)
    ;(async () => {
      try {
        const rows = await db.select('conversations', {}, { order: '-touchedAt', limit: 40 })
        if (!alive) return
        const clean = (rows || []).map((r) => ({
          id: r.id,
          title: r.title || 'محادثة',
          messages: Array.isArray(r.messages) ? r.messages : [],
          capabilityId: r.capabilityId || null,
          provider: r.provider || null,
          model: r.model || null,
          pinned: !!r.pinned,
          archived: !!r.archived,
          touchedAt: r.touchedAt || r.createdAt,
        }))
        setConversations(clean)
        if (clean[0]) setActiveId(clean[0].id)
      } catch {
        if (alive) reportPersistenceFailure('تعذّر تحميل المحادثات المحفوظة. تحقّق من مساحة التخزين أو من اتصال الحساب السحابي، ثم أعد تحميل الصفحة.')
      }
      if (alive) setLoadingConversations(false)
    })()
    return () => { alive = false }
  }, [user?.id, reportPersistenceFailure])

  const persistConversation = useCallback((conv) => {
    if (!conv) return
    clearTimeout(timers.current[conv.id])
    timers.current[conv.id] = setTimeout(() => {
      const payload = {
        title: String(conv.title || 'محادثة').slice(0, 90),
        messages: trimMessages(conv.messages),
        capabilityId: conv.capabilityId || null,
        provider: conv.provider || null,
        model: conv.model || null,
        pinned: !!conv.pinned,
        archived: !!conv.archived,
        touchedAt: new Date().toISOString(),
      }
      db.upsert('conversations', payload, conv.id)
        .then(() => { persistenceFailureNotified.current = false })
        .catch(() => reportPersistenceFailure('تعذّر حفظ المحادثة. تحقّق من مساحة التخزين المحلية أو من اتصال الحساب السحابي قبل مغادرة الصفحة.'))
    }, 550)
  }, [reportPersistenceFailure])

  const updateConversation = useCallback((id, patch) => {
    setConversations((prev) => {
      const idx = prev.findIndex((c) => c.id === id)
      if (idx === -1) return prev
      const next = [...prev]
      const merged = {
        ...next[idx],
        ...patch,
        touchedAt: new Date().toISOString(),
      }
      next[idx] = merged
      if (patch.messages || patch.title || patch.pinned !== undefined || patch.archived !== undefined) persistConversation(merged)
      return [...next].sort((a, b) => String(b.touchedAt || '').localeCompare(String(a.touchedAt || '')))
    })
  }, [persistConversation])

  const createConversation = useCallback((init = {}) => {
    const conv = {
      id: uid(),
      title: init.title || 'محادثة جديدة',
      messages: init.messages || [],
      capabilityId: init.capabilityId || null,
      provider: init.provider || null,
      model: init.model || null,
      touchedAt: new Date().toISOString(),
    }
    setConversations((prev) => [conv, ...prev])
    setActiveId(conv.id)
    if (conv.messages.length) persistConversation(conv)
    return conv.id
  }, [persistConversation])

  const deleteConversation = useCallback(async (id) => {
    clearTimeout(timers.current[id])
    try {
      await db.delete('conversations', id)
      setConversations((prev) => prev.filter((c) => c.id !== id))
      setActiveId((cur) => (cur === id ? null : cur))
      persistenceFailureNotified.current = false
    } catch {
      reportPersistenceFailure('لم تُحذف المحادثة من التخزين؛ أبقيتها ظاهرة لتجنّب فقدانها. تحقّق من الاتصال ثم أعد المحاولة.')
    }
  }, [reportPersistenceFailure])

  const renameConversation = useCallback((id, title) => {
    updateConversation(id, { title: String(title).slice(0, 90) })
  }, [updateConversation])

  /* مزامنة عناوين الخدمات مع المحرّك */
  useEffect(() => {
    configure(settings)
  }, [settings.ollamaHost, settings.comfyHost, settings.bridgeHost, settings.relayServices, settings])

  /* الاتصال بـ Ollama */
  const refreshOllama = useCallback(async (silent = false) => {
    if (!silent) setOllama((o) => ({ ...o, status: o.models.length ? 'online' : 'checking' }))
    try {
      const models = await ollamaTags()
      setOllama({ status: 'online', models, error: '' })
      return models
    } catch (err) {
      setOllama({ status: 'offline', models: [], error: err?.message || 'لا اتصال' })
      return []
    }
  }, [])

  useEffect(() => { refreshOllama(true) }, [refreshOllama])

  /* اختيار نموذج محلي افتراضي */
  useEffect(() => {
    if (ollama.status !== 'online' || !ollama.models.length) return
    if (!ollama.models.some((m) => m.name === settings.localModel)) {
      setSettings({ localModel: ollama.models[0].name })
    }
  }, [ollama.status, ollama.models, settings.localModel, setSettings])

  /* الدروس المستفادة — يتعلمها المساعد من أخطائه */
  const refreshLessons = useCallback(async () => {
    try {
      const rows = await db.select('lessons', {}, { order: '-createdAt', limit: 60 })
      setLessons((rows || []).map((r) => ({
        id: r.id,
        mistake: r.mistake || '',
        lesson: r.lesson || '',
        source: r.source || 'manual',
        createdAt: r.createdAt,
      })))
    } catch { /* لا دروس بعد */ }
  }, [user?.id])

  useEffect(() => { refreshLessons() }, [refreshLessons])

  const addLesson = useCallback(async ({ mistake, lesson, source = 'manual' }) => {
    const clean = String(lesson || '').trim().slice(0, 600)
    if (!clean) return null
    const payload = { mistake: String(mistake || '').slice(0, 300), lesson: clean, source, createdAt: new Date().toISOString() }
    try {
      const row = await db.insert('lessons', payload)
      setLessons((prev) => [{ id: row?.id || `l_${Date.now()}`, ...payload }, ...prev].slice(0, 60))
      return true
    } catch {
      return false
    }
  }, [])

  const removeLesson = useCallback(async (id) => {
    setLessons((prev) => prev.filter((l) => l.id !== id))
    try { await db.delete('lessons', id) } catch { /* ignore */ }
  }, [])

  /* سجل جلسة وصيغ قابلة لإعادة الاستخدام — لا يُحفظ أي منهما في قاعدة البيانات. */
  const recordActivity = useCallback(({ title, area = 'التطبيق', status = 'info', detail = '' } = {}) => {
    setActivityLog((prev) => [{
      id: uid(),
      title: String(title || 'نشاط').slice(0, 90),
      area: String(area || 'التطبيق').slice(0, 40),
      status: ['success', 'error', 'info'].includes(status) ? status : 'info',
      detail: String(detail || '').slice(0, 80),
      at: new Date().toISOString(),
    }, ...prev].slice(0, 100))
  }, [])

  const clearActivity = useCallback(() => setActivityLog([]), [])

  /* سجل النشاط دائم عبر الجلسات (محلي على الجهاز فقط) */
  useEffect(() => {
    try { localStorage.setItem('aios_activity_v1', JSON.stringify(activityLog.slice(0, 100))) } catch { /* quota */ }
  }, [activityLog])

  const addWorkflow = useCallback(({ title, prompt, cadence = 'عند الحاجة' } = {}) => {
    const item = {
      id: uid(),
      title: String(title || '').trim().slice(0, 80),
      prompt: String(prompt || '').trim().slice(0, 3000),
      cadence: String(cadence || 'عند الحاجة').slice(0, 40),
    }
    if (!item.title || !item.prompt) return false
    setWorkflows((prev) => [item, ...prev].slice(0, 40))
    return true
  }, [])

  const removeWorkflow = useCallback((id) => setWorkflows((prev) => prev.filter((item) => item.id !== id)), [])

  /* فحص حالة الخدمات المحلية الثلاث */
  const checkServices = useCallback(async () => {
    const [o, c, p] = await Promise.all([
      ollamaTags().then((m) => m.length > 0).catch(() => false),
      comfyPing(),
      pcPing(),
    ])
    setServices({ ollama: o, comfy: c, pc: p, checked: true })
    return { ollama: o, comfy: c, pc: p }
  }, [])

  useEffect(() => {
    checkServices()
    const onFocus = () => checkServices()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [checkServices])
  /* إعادة الفحص عند تغيير عنوان خدمة أو مسار التمرير */
  const hostKey = `${settings.ollamaHost || ''}|${settings.comfyHost || ''}|${settings.bridgeHost || ''}|${settings.relayServices ? 1 : 0}`
  const lastHostKey = useRef('')
  useEffect(() => {
    if (!lastHostKey.current) { lastHostKey.current = hostKey; return }
    if (lastHostKey.current === hostKey) return
    lastHostKey.current = hostKey
    configure(settings)
    refreshOllama(true)
    checkServices()
  }, [hostKey, settings, refreshOllama, checkServices])

  const pushToast = useCallback((text, tone = 'info') => {
    const id = uid()
    setToasts((t) => [...t, { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
    const entry = { id, text: String(text), tone, at: Date.now() }
    const next = [entry, ...notificationsRef.current].slice(0, 50)
    notificationsRef.current = next
    setNotifications(next)
    try { localStorage.setItem('aios_notifications_v1', JSON.stringify(next)) } catch { /* quota */ }
  }, [])

  useEffect(() => { notificationsRef.current = notifications }, [notifications])

  const clearNotifications = useCallback(() => {
    notificationsRef.current = []
    setNotifications([])
    try { localStorage.removeItem('aios_notifications_v1') } catch { /* ignore */ }
  }, [])
  persistenceToastRef.current = pushToast

  const dismissToast = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const value = {
    user,
    settings,
    setSettings,
    ollama,
    refreshOllama,
    conversations,
    loadingConversations,
    activeId,
    setActiveId,
    createConversation,
    updateConversation,
    deleteConversation,
    renameConversation,
    toasts,
    pushToast,
    dismissToast,
    notifications,
    clearNotifications,
    lessons,
    refreshLessons,
    addLesson,
    removeLesson,
    activityLog,
    recordActivity,
    clearActivity,
    workflows,
    addWorkflow,
    removeWorkflow,
    services,
    checkServices,
    localReady: ollama.status === 'online' && ollama.models.length > 0,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
