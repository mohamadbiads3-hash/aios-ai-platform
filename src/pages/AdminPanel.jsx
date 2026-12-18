import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import QuickConnect from '../components/QuickConnect'
import { useApp } from '../hooks/useAppState'
import { db } from '../lib/db'
import { saveTextFile } from '../fileExport'
import {
  ollamaPull, ollamaDelete, formatBytes, findCloudProfile,
  CLOUD_PROFILES, getEndpoints, relayState, cloudChat, keyedCloudChat, ollamaChat,
} from '../engine'
import { CAPABILITY_TABS, CAPABILITY_COUNT, searchCapabilities } from '../capabilities'

const TABS = [
  { id: 'overview', title: 'نظرة عامة', icon: 'LayoutDashboard' },
  { id: 'files', title: 'ملفات الموقع', icon: 'FolderTree' },
  { id: 'models', title: 'النماذج', icon: 'Cpu' },
  { id: 'cloud', title: 'السحابة والمظهر', icon: 'Cloud' },
  { id: 'caps', title: 'القدرات', icon: 'Zap' },
  { id: 'lessons', title: 'الدروس', icon: 'GraduationCap' },
  { id: 'connect', title: 'الاتصال', icon: 'Plug' },
  { id: 'team', title: 'الفريق والصلاحيات', icon: 'Users' },
]

const ACCENTS = [
  { id: 'blue', name: 'أزرق بنفسجي', from: '#3B82F6', to: '#6366F1' },
  { id: 'violet', name: 'بنفسجي وردي', from: '#8B5CF6', to: '#D946EF' },
  { id: 'emerald', name: 'زمردي', from: '#10B981', to: '#2DD4BF' },
  { id: 'amber', name: 'عنبري', from: '#F59E0B', to: '#FB7185' },
  { id: 'rose', name: 'وردي', from: '#F43F5E', to: '#A855F7' },
]

const PHONE_MODELS = [
  { name: 'qwen2.5:0.5b', title: 'Qwen 2.5 نصف مليار', gb: 0.4, ram: '٢ ج.ب', desc: 'أخفّ نموذج محادثة عملي — يعمل على أي جهاز تقريباً.' },
  { name: 'llama3.2:1b', title: 'Llama 3.2 صغير', gb: 1.3, ram: '٤ ج.ب', desc: 'نموذج ميتا الخفيف — توازن جيد بين السرعة والفهم.' },
  { name: 'qwen2.5-coder:1.5b', title: 'Qwen Coder صغير', gb: 1.0, ram: '٤ ج.ب', desc: 'أفضل نموذج برمجة بحجم صغير جداً.' },
  { name: 'deepseek-r1:1.5b', title: 'DeepSeek R1 صغير', gb: 1.1, ram: '٤ ج.ب', desc: 'يعرض خطوات تفكيره — مفيد للرياضيات.' },
  { name: 'gemma3:1b', title: 'Gemma 3 صغير', gb: 0.8, ram: '٣ ج.ب', desc: 'نموذج جوجل الاقتصادي للمهام اليومية.' },
  { name: 'tinyllama', title: 'TinyLlama', gb: 0.6, ram: '٣ ج.ب', desc: 'أسرع استجابة ممكنة على أجهزة ضعيفة.' },
]

const NAME_SAFE = /[^\w.\-/]/g

function isCodeName(name) {
  return /\.(html?|css|js|jsx|ts|tsx|json|md|txt|py|sql|yml|yaml|xml|sh|bat|cjs|mjs)$/i.test(name || '')
}

function stripFence(text) {
  let c = String(text || '')
  const open = c.match(/^\s*```[a-zA-Z0-9+#._-]*[ \t]*\n?/)
  if (open) c = c.slice(open[0].length)
  c = c.replace(/\n?```\s*$/, '')
  return c
}

function kb(n) {
  if (!n) return '0 ك.ب'
  return n > 1048576 ? `${(n / 1048576).toFixed(2)} م.ب` : `${(n / 1024).toFixed(1)} ك.ب`
}

function Tile({ icon, label, value, hint, tone = 'text-indigo-700' }) {
  return (
    <div className="admin-tile p-3">
      <div className="flex items-center gap-1.5 mb-1">
        <Icon name={icon} size={12} className={tone} />
        <span className="text-[9.5px] text-slate-500">{label}</span>
      </div>
      <p className="text-[18px] font-extrabold text-slate-900 leading-none">{value}</p>
      {hint && <p className="text-[9px] text-slate-500 mt-1 leading-relaxed">{hint}</p>}
    </div>
  )
}

/* ────────────────────────── تبويب الملفات ────────────────────────── */

function FilesTab({ pushToast }) {
  const { settings } = useApp()
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeId, setActiveId] = useState(null)
  const [draft, setDraft] = useState('')
  const [dirty, setDirty] = useState(false)
  const [query, setQuery] = useState('')
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [newName, setNewName] = useState('')
  const [showNew, setShowNew] = useState(false)
  const saveTimers = useRef({})
  const saveVersions = useRef({})
  const saveQueues = useRef({})
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  const [saveStatus, setSaveStatus] = useState('idle')
  const importRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await db.select('workspace', {}, { order: '-updatedAt', limit: 200 })
      const clean = (rows || []).map((r) => ({
        id: r.id,
        name: r.name || 'ملف',
        content: typeof r.content === 'string' ? r.content : '',
        updatedAt: r.updatedAt || r.updatedAt || r.createdAt || '',
      }))
      setFiles(clean)
      if (clean[0] && !activeId) setActiveId(clean[0].id)
    } catch {
      pushToast('تعذّر تحميل الملفات', 'error')
    } finally {
      setLoading(false)
    }
  }, [activeId, pushToast])

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const active = files.find((f) => f.id === activeId) || null

  useEffect(() => {
    const f = files.find((x) => x.id === activeId)
    setDraft(f?.content || '')
    setDirty(false)
    setSaveStatus('idle')
    setAiNote('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])

  const persist = useCallback((file, content, immediate = false) => {
    if (!file) return Promise.resolve(false)
    clearTimeout(saveTimers.current[file.id])
    const version = (saveVersions.current[file.id] || 0) + 1
    saveVersions.current[file.id] = version
    if (activeIdRef.current === file.id) setSaveStatus(immediate ? 'saving' : 'pending')

    const perform = () => {
      const previous = saveQueues.current[file.id] || Promise.resolve()
      const next = previous.catch(() => {}).then(async () => {
        if (saveVersions.current[file.id] !== version) return false
        if (activeIdRef.current === file.id) setSaveStatus('saving')
        const updatedAt = new Date().toISOString()
        await db.upsert('workspace', { name: file.name, content, updatedAt }, file.id)
        if (saveVersions.current[file.id] === version) {
          setFiles((prev) => prev.map((item) => item.id === file.id ? { ...item, content, updatedAt } : item))
        }
        if (saveVersions.current[file.id] === version && activeIdRef.current === file.id) {
          setDirty(false)
          setSaveStatus('saved')
        }
        return true
      }).catch((err) => {
        if (saveVersions.current[file.id] === version && activeIdRef.current === file.id) setSaveStatus('error')
        pushToast(err?.message || 'تعذّر حفظ الملف؛ بقيت التعديلات في المحرر', 'error')
        return false
      })
      saveQueues.current[file.id] = next
      return next
    }

    if (immediate) return perform()
    return new Promise((resolve) => {
      saveTimers.current[file.id] = setTimeout(() => { perform().then(resolve) }, 500)
    })
  }, [pushToast])

  const saveNow = async () => {
    if (!active) return
    const ok = await persist(active, draft, true)
    if (ok) pushToast('تم حفظ الملف', 'ok')
  }

  const onChange = (value) => {
    setDraft(value)
    setDirty(true)
    if (!active) return
    setFiles((prev) => prev.map((f) => (f.id === active.id ? { ...f, content: value } : f)))
    persist(active, value)
  }

  const createFile = async () => {
    const clean = String(newName || '').trim().replace(NAME_SAFE, '')
    if (!clean) { pushToast('اكتب اسم ملف صالحاً', 'warn'); return }
    if (files.some((f) => f.name === clean)) { pushToast('الاسم مستخدم بالفعل', 'warn'); return }
    const id = `f_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`
    const payload = { name: clean, content: '', updatedAt: new Date().toISOString() }
    try {
      await db.upsert('workspace', payload, id)
      setFiles((prev) => [{ id, ...payload }, ...prev])
      setActiveId(id)
      setNewName('')
      setShowNew(false)
      pushToast(`أُنشئ ${clean}`, 'ok')
    } catch {
      pushToast('تعذّر إنشاء الملف', 'error')
    }
  }

  const importFromBuilder = async () => {
    try {
      // منشئ التطبيقات الجديد يحفظ كل مشروع بمعرّفه الخاص؛ نستورد أحدث مشروع
      // عدّلته. (المعرّف القديم الثابت 'builder' لم يعد يُكتب.)
      const rows = await db.select('projects', {}, { order: '-updatedAt', limit: 1 })
      const row = rows?.[0] || null
      const list = Array.isArray(row?.files) ? row.files : []
      if (!list.length) { pushToast('لا ملفات في مشروع الاستوديو بعد', 'warn'); return }
      for (const f of list) {
        const id = `f_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`
        // eslint-disable-next-line no-await-in-loop
        await db.upsert('workspace', { name: f.name, content: f.content || '', updatedAt: new Date().toISOString() }, id)
      }
      await load()
      pushToast(`استُوردت ${list.length} ملفات من مشروع الاستوديو`, 'ok')
    } catch {
      pushToast('تعذّر الاستيراد', 'error')
    }
  }

  const importLocal = async (file) => {
    if (!file) return
    try {
      if (file.size > 5 * 1024 * 1024) { pushToast('حجم الملف يتجاوز الحد الآمن البالغ 5 م.ب', 'warn'); return }
      const text = await file.text()
      if (text.length > 300000 && !window.confirm('الملف أكبر من حد مساحة الملفات (300 ألف حرف). سيُحفظ أول 300 ألف حرف فقط. هل تريد المتابعة؟')) return
      const base = String(file.name || 'ملف').replace(NAME_SAFE, '-')
      const id = `f_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`
      const payload = { name: base, content: text.slice(0, 300000), updatedAt: new Date().toISOString() }
      await db.upsert('workspace', payload, id)
      setFiles((prev) => [{ id, ...payload }, ...prev])
      setActiveId(id)
      pushToast(`أُضيف ${base} إلى ملفاتك`, 'ok')
    } catch {
      pushToast('تعذّر قراءة الملف', 'error')
    }
  }

  const downloadAll = async () => {
    if (!files.length) { pushToast('لا ملفات', 'warn'); return }
    const results = await Promise.allSettled(files.map((f) => saveTextFile(f.content || '', f.name, 'text/plain')))
    const completed = results.filter((r) => r.status === 'fulfilled').length
    const failed = results.length - completed
    pushToast(failed ? `نُزّل ${completed} من ${files.length} ملفاً؛ تعذّر ${failed}` : `نُزّلت ${completed} ملفات`, failed ? 'warn' : 'ok')
  }

  const removeFile = async (file) => {
    if (!file) return
    if (!window.confirm(`حذف ${file.name} نهائياً من مساحة الملفات؟`)) return
    try {
      await db.delete('workspace', file.id)
      setFiles((prev) => prev.filter((f) => f.id !== file.id))
      if (activeId === file.id) setActiveId(null)
      pushToast(`حُذف ${file.name}`, 'ok')
    } catch {
      pushToast('تعذّر الحذف', 'error')
    }
  }

  const renameFile = async (file) => {
    if (!file) return
    const next = window.prompt('الاسم الجديد', file.name)
    if (!next) return
    const clean = next.trim().replace(NAME_SAFE, '')
    if (!clean || clean === file.name) return
    try {
      await db.upsert('workspace', { name: clean, content: file.content, updatedAt: new Date().toISOString() }, file.id)
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, name: clean, updatedAt: new Date().toISOString() } : f)))
      pushToast('تم تغيير الاسم', 'ok')
    } catch {
      pushToast('تعذّر التغيير', 'error')
    }
  }

  const download = async (file) => {
    if (!file) return
    try {
      await saveTextFile(file.content || '', file.name, 'text/plain')
      pushToast(`تم تحميل ${file.name}`, 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر التحميل', 'error')
    }
  }

  const runAi = async (mode) => {
    if (!active) { pushToast('اختر ملفاً أولاً', 'warn'); return }
    const ask = mode === 'explain'
      ? `اشرح الملف ${active.name} بالعربية: ما وظيفته، تدفّق عمله، وأي مخاطر أو أخطاء محتملة. كن مختصراً ومرتّباً.`
      : aiPrompt.trim()
    if (!ask) { pushToast('اكتب ما تريد تعديله', 'warn'); return }
    setAiBusy(true)
    setAiNote('')
    try {
      const prompt = mode === 'explain'
        ? ask + `\n\n--- الملف ${active.name} ---\n${draft.slice(0, 24000)}`
        : `أنت مهندس برمجيات. أعد كتابة الملف التالي كاملاً بعد تنفيذ الطلب.
أخرج محتوى الملف الجديد فقط بلا أي شرح ولا مقدمة ولا علامات سياج.
حافظ على وظائف الملف الحالية ما لم يطلب التغيير.

الطلب: ${ask}

--- اسم الملف: ${active.name} ---
${draft.slice(0, 24000)}`
      let text = ''
      const messages = [{ role: 'user', content: prompt }]
      if (settings.provider === 'local') {
        text = await ollamaChat({ model: settings.localModel, messages, temperature: 0.25, numCtx: settings.numCtx || 8192 })
      } else if (settings.provider === 'cloudkey') {
        text = await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, messages })
      } else {
        text = await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, messages, profile: settings.cloudProfile })
      }
      text = String(text || '').trim()
      if (!text) { pushToast('لم يصل نص من المحرّك', 'warn'); return }
      if (mode === 'explain') {
        setAiNote(text)
        pushToast('تم التحليل', 'ok')
      } else {
        const clean = stripFence(text)
        onChange(clean)
        setAiNote(`طُبِّق التعديل بالذكاء الاصطناعي — ${kb(clean.length)}. راجع ثم حمّل الملف.`)
        pushToast('حُدِّث الملف — راجع النتيجة', 'ok')
        setAiPrompt('')
      }
    } catch (err) {
      pushToast(err?.say || err?.message || 'تعذّر تنفيذ الطلب', 'error')
    } finally {
      setAiBusy(false)
    }
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return files
    return files.filter((f) => f.name.toLowerCase().includes(q) || (f.content || '').toLowerCase().includes(q))
  }, [files, query])

  const totalSize = files.reduce((s, f) => s + (f.content?.length || 0), 0)
  const lines = draft ? draft.split('\n').length : 0

  return (
    <div className="grid lg:grid-cols-[260px,1fr] gap-3">
      {/* قائمة الملفات */}
      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-2.5 flex flex-col max-h-[560px]">
        <div className="flex items-center gap-1.5 mb-2">
          <Icon name="FolderTree" size={13} className="text-indigo-700" />
          <span className="text-[11.5px] font-bold text-slate-900">ملفات الموقع</span>
          <span className="chip ms-auto">{files.length}</span>
        </div>
        <div className="field rounded-lg flex items-center gap-1.5 px-2 py-1.5 mb-1.5">
          <Icon name="Search" size={11} className="text-slate-500 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث في الأسماء والمحتوى…"
            className="bg-transparent outline-none w-full text-[11px] text-slate-800 placeholder:text-slate-500"
          />
        </div>
        <div className="flex gap-1 mb-1.5">
          <button onClick={() => setShowNew((v) => !v)} className="flex-1 text-[10px] px-2 py-1.5 rounded-lg btn-primary text-slate-900 font-semibold flex items-center justify-center gap-1">
            <Icon name="FilePlus2" size={10} /> ملف جديد
          </button>
          <button onClick={importFromBuilder} className="text-[10px] px-2 py-1.5 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05] flex items-center gap-1" title="استيراد ملفات مشروع الاستوديو">
            <Icon name="UploadCloud" size={10} /> استيراد
          </button>
        </div>
        <div className="flex gap-1 mb-1.5">
          <button onClick={() => importRef.current?.click()} className="flex-1 text-[9.5px] px-1.5 py-1 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05] flex items-center justify-center gap-1">
            <Icon name="UploadCloud" size={9} /> من جهازي
          </button>
          <button onClick={downloadAll} className="flex-1 text-[9.5px] px-1.5 py-1 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05] flex items-center justify-center gap-1">
            <Icon name="Download" size={9} /> تحميل الكل
          </button>
          <input
            ref={importRef}
            type="file"
            accept=".txt,.md,.json,.js,.jsx,.ts,.tsx,.css,.html,.py,.sql,.yml,.yaml,.xml,.csv"
            className="hidden"
            onChange={(e) => { importLocal(e.target.files?.[0]); e.target.value = '' }}
          />
        </div>
        {showNew && (
          <div className="flex gap-1 mb-1.5 anim-fade">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') createFile() }}
              placeholder="style.css"
              dir="ltr"
              className="field rounded-lg flex-1 px-2 py-1.5 text-[11px] text-slate-900 outline-none ltr text-left"
            />
            <button onClick={createFile} className="text-[10px] px-2 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-700 border border-emerald-400/25">إنشاء</button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto scroll-thin space-y-0.5">
          {loading && <p className="text-[10.5px] text-slate-500 px-1 py-3">جارٍ التحميل…</p>}
          {!loading && visible.length === 0 && (
            <div className="text-center py-6 px-2">
              <Icon name="FolderTree" size={20} className="mx-auto text-slate-600 mb-1.5" />
              <p className="text-[10.5px] text-slate-500 leading-relaxed">
                {files.length ? 'لا نتائج' : 'لا ملفات بعد — أنشئ ملفاً أو استورد ملفات مشروعك.'}
              </p>
            </div>
          )}
          {visible.map((f) => (
            <button
              key={f.id}
              onClick={() => setActiveId(f.id)}
              className={`w-full text-right flex items-center gap-1.5 px-2 py-1.5 rounded-lg transition-colors ${f.id === activeId ? 'bg-indigo-500/15 text-slate-900 border border-indigo-400/25' : 'text-slate-500 hover:bg-black/[0.05] border border-transparent'}`}
            >
              <Icon name={isCodeName(f.name) ? 'FileCode2' : 'FileText'} size={11} className="shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] truncate ltr text-right" dir="ltr">{f.name}</span>
                <span className="block text-[9px] text-slate-600">{kb(f.content.length)}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="text-[9px] text-slate-600 mt-1.5 px-0.5">الإجمالي {kb(totalSize)}</p>
      </div>

      {/* المحرر */}
      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] flex flex-col min-h-[420px]">
        {active ? (
          <>
            <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2.5 py-2 border-b border-black/[0.08]">
              <Icon name="Pencil" size={12} className="text-indigo-700" />
              <span className="text-[11.5px] font-bold text-slate-900 ltr" dir="ltr">{active.name}</span>
              {dirty && <span className="chip chip-accent">غير محفوظ</span>}
              {!dirty && saveStatus === 'pending' && <span className="text-[9px] text-amber-700" role="status">سيُحفظ تلقائياً…</span>}
              {saveStatus === 'saving' && <span className="text-[9px] text-indigo-700" role="status" aria-live="polite">جارٍ الحفظ…</span>}
              {saveStatus === 'saved' && <span className="text-[9px] text-emerald-700" role="status">تم الحفظ</span>}
              {saveStatus === 'error' && <span className="text-[9px] text-rose-600" role="alert">فشل الحفظ — أعد المحاولة</span>}
              <span className="text-[9px] text-slate-500">{lines} سطر · {kb(draft.length)}</span>
              <div className="flex-1" />
              <button onClick={() => renameFile(active)} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05]" title="تغيير الاسم">
                <Icon name="Type" size={12} />
              </button>
              <button onClick={() => download(active)} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05]" title="تحميل">
                <Icon name="Download" size={12} />
              </button>
              <button
                onClick={saveNow}
                disabled={saveStatus === 'saving'}
                className="text-[10px] px-2 py-1 rounded-lg btn-primary text-slate-900 font-semibold flex items-center gap-1"
              >
                <Icon name="Save" size={11} /> حفظ
              </button>
              <button onClick={() => removeFile(active)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-500/10" title="حذف">
                <Icon name="Trash2" size={12} />
              </button>
            </div>

            <textarea
              value={draft}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault()
                  saveNow()
                }
              }}
              dir="ltr"
              spellCheck={false}
              className="codeblock flex-1 w-full bg-[#f8fafc] text-slate-800 p-3 outline-none resize-none scroll-thin min-h-[240px]"
              style={{ fontSize: 12.5, lineHeight: 1.75 }}
            />

            {/* مساعد الذكاء الاصطناعي */}
            <div className="shrink-0 border-t border-black/[0.08] p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Icon name="Sparkles" size={12} className="text-violet-700" />
                <span className="text-[10.5px] font-bold text-slate-700">عدّل هذا الملف بالذكاء الاصطناعي</span>
                <span className="text-[9px] text-slate-500 ms-auto">يكتب الملف كاملاً بعد التعديل</span>
              </div>
              <div className="flex gap-1.5">
                <input
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') runAi('rewrite') }}
                  placeholder="مثال: أضف وضعاً ليلياً واجعل التصميم متجاوباً"
                  className="field rounded-lg flex-1 px-2 py-1.5 text-[11px] text-slate-900 outline-none"
                />
                <button
                  onClick={() => runAi('rewrite')}
                  disabled={aiBusy}
                  className="text-[10px] px-2.5 py-1.5 rounded-lg btn-primary text-slate-900 font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  {aiBusy ? <Icon name="Loader2" size={11} className="animate-spin" /> : <Icon name="Wand2" size={11} />}
                  طبّق
                </button>
                <button
                  onClick={() => runAi('explain')}
                  disabled={aiBusy}
                  className="text-[10px] px-2 py-1.5 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05] disabled:opacity-50"
                >
                  اشرح
                </button>
              </div>
              {aiNote && (
                <div className="rounded-lg border border-violet-400/25 bg-violet-500/[0.08] px-2.5 py-2 max-h-[160px] overflow-y-auto scroll-thin">
                  <p className="text-[10.5px] text-violet-100 leading-relaxed whitespace-pre-wrap">{aiNote}</p>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 px-5 text-center">
            <div className="w-12 h-12 rounded-2xl border border-black/10 bg-black/[0.05] flex items-center justify-center">
              <Icon name="FolderTree" size={20} className="text-slate-600" />
            </div>
            <p className="text-[11.5px] font-semibold text-slate-700">اختر ملفاً من القائمة</p>
            <p className="text-[10px] text-slate-500 leading-relaxed max-w-[300px]">
              تُحفظ ملفاتك هنا في حسابك، وتُحرَّر يدوياً أو بالذكاء الاصطناعي، وتُحمَّل كملفات جاهزة.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

/* ────────────────────────── التبويبات الأخرى ────────────────────────── */

function ModelsTab({ pushToast }) {
  const { ollama, refreshOllama, settings, setSettings } = useApp()
  const [pulls, setPulls] = useState({})
  const [custom, setCustom] = useState('')
  const ctrls = useRef({})

  const startPull = async (name, meta = {}) => {
    const clean = String(name || '').trim()
    if (!clean || pulls[clean]?.active) return
    const ctrl = new AbortController()
    ctrls.current[clean] = ctrl
    setPulls((p) => ({ ...p, [clean]: { active: true, percent: 0, status: 'بدء…', title: meta.title || clean } }))
    try {
      await ollamaPull({
        name: clean,
        signal: ctrl.signal,
        onProgress: (info) => setPulls((p) => ({
          ...p,
          [clean]: { active: info.status !== 'success', percent: info.percent || 0, status: info.status, total: info.total || 0, completed: info.completed || 0, title: meta.title || clean },
        })),
      })
      setPulls((p) => ({ ...p, [clean]: { ...(p[clean] || {}), active: false, percent: 100, status: 'success' } }))
      await refreshOllama(true)
      pushToast(`تم تنزيل ${clean}`, 'ok')
      setSettings({ provider: 'local', localModel: clean })
      setTimeout(() => setPulls((p) => { const n = { ...p }; delete n[clean]; return n }), 4000)
    } catch (err) {
      const aborted = /abort/i.test(err?.name || err?.message || '')
      setPulls((p) => ({ ...p, [clean]: { ...(p[clean] || {}), active: false, status: aborted ? 'ملغى' : 'فشل', error: err?.message } }))
      pushToast(aborted ? 'أُلغي التنزيل' : (err?.message || 'فشل التنزيل'), aborted ? 'info' : 'error')
    }
  }

  const removeModel = async (name) => {
    if (!window.confirm(`حذف ${name} من القرص؟`)) return
    try {
      await ollamaDelete(name)
      if (settings.localModel === name) setSettings({ localModel: '' })
      await refreshOllama(true)
      pushToast(`حُذف ${name}`, 'ok')
    } catch (err) {
      pushToast(err?.message || 'تعذّر الحذف', 'error')
    }
  }

  const installed = new Set(ollama.models.map((m) => m.name))

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-2">
          <Icon name="Cpu" size={13} className="text-indigo-700" />
          <h3 className="text-[12px] font-bold text-slate-900">النماذج المثبّتة على جهازك</h3>
          <span className="chip">{ollama.models.length}</span>
          <button onClick={() => refreshOllama()} className="ms-auto text-[10px] text-indigo-700 flex items-center gap-1">
            <Icon name="RefreshCw" size={10} /> تحديث
          </button>
        </div>
        {ollama.models.length === 0 ? (
          <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-2.5 py-2">
            <p className="text-[10.5px] text-amber-700 leading-relaxed">
              لا نماذج مكتشفة. إن كان Ollama يعمل فعلاً فالمتصفح يمنع قراءة رده — استخدم «ربط الكمبيوتر بثوانٍ» في تبويب الاتصال،
              وسيمرّر الطلبات تلقائياً.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {ollama.models.map((m) => (
              <div key={m.name} className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-black/[0.08] bg-black/[0.05]">
                <Icon name="Cpu" size={11} className="text-indigo-700 shrink-0" />
                <span className="text-[11px] text-slate-900 ltr flex-1 truncate" dir="ltr">{m.name}</span>
                <span className="text-[9.5px] text-slate-500">{formatBytes(m.size)}</span>
                <button onClick={() => setSettings({ provider: 'local', localModel: m.name })} className="p-1 text-slate-500 hover:text-indigo-700" title="استخدام">
                  <Icon name="Play" size={11} />
                </button>
                <button onClick={() => removeModel(m.name)} className="p-1 text-slate-500 hover:text-rose-600" title="حذف">
                  <Icon name="Trash2" size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-2">
          <Icon name="Smartphone" size={13} className="text-emerald-700" />
          <h3 className="text-[12px] font-bold text-slate-900">نماذج خفيفة للأجهزة المحدودة</h3>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
          نماذج بحجم صغير (أقل من ٢ ج.ب) تعمل على الحواسيب المتوسطة والأجهزة الضعيفة — وهي الأكثر نجاحاً في التنزيل.
        </p>
        <div className="grid sm:grid-cols-2 gap-1.5">
          {PHONE_MODELS.map((m) => {
            const pull = pulls[m.name]
            const has = installed.has(m.name)
            return (
              <div key={m.name} className="rounded-xl border border-black/[0.08] bg-black/[0.05] p-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-900 flex-1 truncate">{m.title}</span>
                  {has ? <Icon name="Check" size={11} className="text-emerald-600" /> : <span className="chip">{m.gb} ج.ب</span>}
                </div>
                <p className="text-[9.5px] text-slate-500 mt-0.5 ltr text-right" dir="ltr">{m.name}</p>
                <p className="text-[9.5px] text-slate-500 leading-relaxed mt-1">{m.desc}</p>
                {pull ? (
                  <div className="mt-1.5">
                    <div className="flex items-center justify-between text-[9px] mb-0.5">
                      <span className={pull.error ? 'text-rose-600 truncate' : 'text-slate-500 truncate'}>{pull.error || pull.status}</span>
                      <span className="text-indigo-700 font-mono">{pull.percent || 0}%</span>
                    </div>
                    <div className="bar"><span style={{ width: `${Math.max(pull.percent || 0, 2)}%`, backgroundColor: pull.error ? '#E11D48' : undefined, backgroundImage: pull.error ? 'none' : undefined }} /></div>
                    {pull.active && (
                      <button onClick={() => ctrls.current[m.name]?.abort()} className="mt-1 text-[9px] text-rose-600">إلغاء</button>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => startPull(m.name, { title: m.title })}
                    disabled={has}
                    className={`mt-1.5 w-full py-1.5 rounded-lg text-[10px] font-semibold flex items-center justify-center gap-1 ${has ? 'bg-black/[0.05] text-slate-500' : 'btn-primary text-slate-900'}`}
                  >
                    <Icon name={has ? 'Check' : 'Download'} size={10} /> {has ? 'مثبّت' : 'تنزيل'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-2">
          <Icon name="Download" size={13} className="text-indigo-700" />
          <h3 className="text-[12px] font-bold text-slate-900">تنزيل أي نموذج بالاسم</h3>
        </div>
        <div className="flex gap-1.5">
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') startPull(custom) }}
            placeholder="qwen2.5:7b"
            dir="ltr"
            className="field rounded-lg flex-1 px-2 py-1.5 text-[11px] text-slate-900 outline-none ltr text-left"
          />
          <button onClick={() => startPull(custom)} disabled={!custom.trim()} className="text-[10.5px] px-3 rounded-lg btn-primary text-slate-900 font-semibold disabled:opacity-40">
            تنزيل
          </button>
        </div>
        {pulls[custom.trim()] && (
          <div className="mt-1.5">
            <div className="flex items-center justify-between text-[9px] mb-0.5">
              <span className="text-slate-500 truncate">{pulls[custom.trim()].error || pulls[custom.trim()].status}</span>
              <span className="text-indigo-700 font-mono">{pulls[custom.trim()].percent || 0}%</span>
            </div>
            <div className="bar"><span style={{ width: `${Math.max(pulls[custom.trim()].percent || 0, 2)}%` }} /></div>
          </div>
        )}
        <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
          إن فشل التنزيل فغالباً سبب ذلك أن المتصفح لا يصل إلى Ollama. فعّل الجسر من تبويب الاتصال ثم أعد المحاولة.
        </p>
      </div>
    </div>
  )
}

const FREE_COMPUTE_OFFERS = [
  { name: 'BlueServers', cat: 'grant', duration: 'سنة قابلة للتجديد', specs: 'VPS يبدأ 1vCPU/1GB · خادم مخصص عند إثبات الحاجة · نموذج طلب حتى قرص 250GB+', desc: 'منح استضافة لجامعات ومنظمات ومشاريع مفتوحة المصدر نشطة مع جمهور وتبرير بالأرقام. أقوى مسار مباشر لطلب خادم كبير مجاني.', caveat: 'يتطلب منظمة/فريقًا وبريد منظمة ومشروعًا حيًا وإقرارًا علنيًا بالراعي' },
  { name: 'OSU Open Source Lab', cat: 'grant', duration: 'استضافة مستمرة للمؤهلين', specs: 'VM أو خادم كامل بمواصفات تُبنى حسب الحاجة · خوادم CI مخصصة برام حتى 768GB', desc: 'أعرق مختبر استضافة مفتوح المصدر (Debian/Fedora/Drupal…). الأعلى سقفًا نظريًا لخادم مجاني كبير طويل الأمد.', caveat: 'أصعب قبولًا: ترخيص OSI + نموذج تطوير مفتوح + أثر ومجتمع تجاوز خدمات الاستضافة المجانية' },
  { name: 'ishosting Hosting for Good', cat: 'grant', duration: '12 شهرًا قابل للتجديد سنويًا', specs: 'VPS أو خادم مخصص بمواصفات تُحدد بالمراجعة', desc: 'منحة بنية تحتية لمشاريع OSI أو منظمات غير ربحية نشطة باحتياج واضح ومجتمع ظاهر.', caveat: 'المواصفات غير معلنة مسبقًا وتخضع لقرار المراجعة' },
  { name: 'AWS Open Source Credits', cat: 'grant', duration: 'ائتمان سنة واحدة قابل لإعادة التقديم', specs: 'مبلغ تطلبه وتقدّره بحاسبة AWS ثم يُمنح لتغطية EC2/S3/قواعد بيانات', desc: 'يمكنه تمويل خادم كبير أو GPU لمدة سنة كاملة ضمن الائتمان. أكثر من 200 مشروع مُوّل منذ 2019.', caveat: 'القرار والمبلغ بيد AWS؛ الانتهاء بعد سنة ما لم يُجدَّد' },
  { name: 'Oracle Cloud Always Free', cat: 'lifetime', duration: 'مدى الحياة', specs: 'حتى 2 OCPU ARM · 12GB رام · 200GB تخزين · 10TB نقل/شهر', desc: 'الخادم الدائم المجاني الأقوى للاستضافة العامة اليوم؛ يبقى لاستضافة المنصة والاختبارات الخفيفة.', caveat: 'قد يُسترد عند الخمول 7 أيام؛ بطاقة تحقق؛ منطقة رئيسية ثابتة' },
  { name: 'Modal', cat: 'recurring', duration: '$30/شهر ائتمان حوسبة مجاني', specs: 'GPU خادمي عند الطلب حتى B200/H100 · رام/قرص حسب الطلب · تخزين دائم', desc: 'الأقوى عمليًا لنقل النماذج كنقاط خدمة GPU: يبدأ بالثانية ويتوسع فورًا. الائتمان الشهري المتكرر لا ينتهي ما دامت الخطة.', caveat: 'الائتمان للحوسبة فقط؛ Model APIs تُحاسب منفصلة بالتوكن' },
  { name: 'Kaggle Notebooks', cat: 'recurring', duration: 'حصص أسبوعية مجانية متكررة', specs: 'T4×2 مع 29GB رام أو TPU بمضيف 330GB موثق · جلسات 12/9 ساعات · 20GB مخرجات محفوظة', desc: 'أقوى مختبر مجاني متكرر لاختبارات وتقييم النماذج دفعات في أسبوع. حوالي 30 ساعة GPU أسبوعيًا حسب حسابك.', caveat: 'ليس خادمًا دائمًا؛ تحقق هاتفي؛ قد توجد قوائم انتظار' },
  { name: 'Saturn Cloud Free', cat: 'recurring', duration: 'حتى ~30 ساعة/شهر (تحقق بالحساب)', specs: 'CPU حتى 8 أنوية/64GB أو GPU ‏T4 حسب الصفحات الرسمية التاريخية', desc: 'ساعات مجانية شهرية على أجهزة كبيرة نسبيًا للاختبارات والتدريب الخفيف.', caveat: 'صفحات الأسعار الحالية غامضة حول الحصص؛ تأكد داخل حسابك قبل الاعتماد' },
  { name: 'ModelScope Notebook', cat: 'onetime', duration: 'CPU طويل الأمد + GPU مرة واحدة', specs: 'CPU ‏8 أنوية/32GB · تخزين دائم 100GB · GPU ‏24GB لمرة واحدة 36 ساعة', desc: 'أقوى عرض تخزين دائم في بيئة Notebook مجانية، مع CPU مجاني طويل الأمد بعد نفاد GPU.', caveat: 'يتطلب حساب Alibaba الصين وتحققًا حقيقيًا؛ GPU ليس شهريًا' },
  { name: 'Lightning AI', cat: 'onetime', duration: 'ائتمانات بدء حتى ~50 ساعة GPU', specs: 'GPU حتى A100/H100 بالائتمان · تخزين دائم 50GB · Studio مجاني يُعاد كل 4 ساعات', desc: 'ممتاز لدفعات تدريب/اختبار قصيرة وقوية خلال عمر الائتمان (12 شهرًا).', caveat: 'الائتمان مرة واحدة (5 تُمنح فورًا و25 بعد إضافة بطاقة) ثم مدفوع' },
  { name: 'Azure Free Account', cat: 'year', duration: '$200/30 يومًا + مزايا 12 شهرًا', specs: 'ائتمان لتشغيل أي خدمة · VM صغيرة B1s/B2pts/B2ats ‏750 ساعة/شهر لكل نوع لسنة', desc: 'الائتمان يتيح تشغيل خادم كبير مؤقتًا، ثم تبقى المزايا الصغيرة مجانية 12 شهرًا.', caveat: 'يلزم الترقية لـ Pay-as-you-go خلال 30 يومًا والبطاقة قد تُخصم بعد نفاد المجاني' },
  { name: 'AWS Free Tier', cat: 'year', duration: 'حتى $200 خلال 6 أشهر', specs: 'ائتمانات خدمات AWS (EC2/S3/قواعد) بمستوى Free Plan', desc: 'قوة الائتمان تسمح بخادم أكبر مؤقتًا لأسابيع/شهور حسب السعر.', caveat: 'يُغلق الحساب بعد 6 أشهر أو نفاد الائتمان ما لم يتحول لمدفوع' },
  { name: 'GCP Free Trial + e2-micro', cat: 'year', duration: '$300/90 يومًا + e2-micro دائم', specs: 'تجربة بلا GPU أثناء الفترة المجانية · e2-micro ‏1GB/30GB دائم بمناطق أمريكية محددة', desc: 'الدائم الصغير مثل Oracle لكن بمواصفات أضعف بكثير؛ الائتمان مفيد للخدمات لا GPU.', caveat: 'لا GPU في التجربة؛ الخروج المجاني محدود جغرافيًا' },
  { name: 'Google Colab', cat: 'recurring', duration: 'جلسات مجانية حتى ~12 ساعة', specs: 'GPU/TPU غير مضمون النوع · حدود غير معلنة ومتغيرة', desc: 'أسرع اختبار تفاعلي لنموذج في المتصفح دون إعداد.', caveat: 'ممنوع الاستضافة/SSH في المجاني؛ قد ينقطع دون تحذير' },
  { name: 'GratisVPS', cat: 'year', duration: 'سنة واحدة مجانًا', specs: '2 vCPU · 2GB رام · 40GB NVMe · 5TB نقل · بلا بطاقة', desc: 'VPS حقيقي بـroot لمدة سنة كاملة عبر إعلانات وسعة فائضة منذ 2013.', caveat: 'يُحذف تلقائيًا بانتهاء السنة؛ IP مشترك؛ بلا نسخ احتياطي مجاني' },
  { name: 'Simafri VPS for Open Source', cat: 'lifetime', duration: 'طالما المشروع حي', specs: 'مدار بالكامل: 2 vCPU · 4GB رام · 50GB NVMe + مراقبة ونسخ ليلية', desc: 'خادم مُدار مجاني لمشاريع مفتوحة المصدر نشطة بترخيص معترف به وصيانة معلنة.', caveat: 'تقديم ومراجعة؛ يُوقف بعد 12 شهرًا بلا commits (مع إشعار 3 أشهر)' },
  { name: 'Hugging Face Spaces', cat: 'recurring', duration: 'حصص Demo/ZeroGPU متكررة', specs: 'CPU ‏2vCPU/16GB/50GB (قيود خطة) · GPU بمنح مجتمعية · ينام بعد 48 ساعة', desc: 'مناسب لعروض نماذج عامة قابلة للمشاركة واختبارات صغيرة متكررة، لا لخادم خاص دائم.', caveat: 'إنشاء Spaces حوسبية يتطلب خطة مدفوعة حاليًا عدا ZeroGPU للمؤهلين' },
  { name: 'Vyce Vps-Mini', cat: 'lifetime', duration: 'مجاني مدى الحياة مع تجديد يدوي', specs: '1 vCPU · 2GB رام · 6GB قرص · IPv6 عام وroot SSH', desc: 'أسهل VPS دائم بلا بطاقة عبر GitHub عمره 30+ يومًا، للسكربتات والتعلم.', caveat: 'الموقع لم يستجب أثناء التحقق؛ يجب التجديد وإلا حُذف بعد 3 أيام توقف' },
  { name: 'Google Cloud e2-micro', cat: 'lifetime', duration: 'مدى الحياة', specs: '1 e2-micro · 1GB رام · 30GB قرص · مناطق أمريكية فقط', desc: 'خادم دائم صغير للبوتات والسكربتات الخفيفة فقط.', caveat: 'أضعف بكثير من Oracle؛ نقل مجاني 1GB/شهر فقط' },
  { name: 'E2B Hobby', cat: 'onetime', duration: 'ائتمان $100 مرة واحدة', specs: 'CPU حتى 8 vCPU/8GB · جلسة حتى ساعة · صناديق معزولة فورية', desc: 'ممتاز لاختبارات كود ووكلاء قصيرة معزولة بلا إدارة خادم.', caveat: 'CPU فقط وائتمان ينفد؛ ليس خادمًا دائمًا' },
]

const CHEAP_READY_OFFERS = [
  { id: 'hetzner-auction-64', name: 'Hetzner Server Auction 64GB', kind: 'flat', monthly: 52, specs: 'خادم مخصص مُجدَّد · رام 64GB شائع · أقراص NVMe متغيرة · مزاد هولندي ينخفض سعره حتى الشراء', role: 'أقوى رام ≥45GB بأقل سعر شهري ثابت — راقب المزاد والتقط 64GB عند ~€47.70+', url: 'https://www.hetzner.com/dedicated-rootserver/auction/', note: 'السعر الرسمي يبدأ من €47.70/شهر حسب الخادم · المواصفات تختلف بالمزاد · فوق سقف الدولار اليومي قليلًا' },
  { id: 'oracle-a1-payg-50', name: 'Oracle Ampere A1 PAYG 50GB', kind: 'hourly', hourly: 0.095, specs: '2 OCPU ARM · رام 50GB قابل للضبط · قرص Block حتى 200GB مجانًا', role: 'الأقرب لسعر $0.10/ساعة برام 50GB عند الطلب؛ خصم Always Free يغطي أول 12GB و2 OCPU', url: 'https://cloud.oracle.com/compute/instances', note: 'السعر القائمي $0.095/ساعة قبل خصم المجاني؛ التشغيل 24/7 بعد الخصم ≈ $41/شهر' },
  { id: 'hetzner-cx43', name: 'Hetzner Cloud CX43', kind: 'flat', monthly: 17, specs: '8 vCPU مشتركة · 16GB رام · 160GB NVMe · Linux root', role: 'خادم دائم رخيص للمنصة والاختبارات الخفيفة ونماذج CPU صغيرة', url: 'https://console.hetzner.com/', note: 'فاتورة شهرية ثابتة تقريبًا؛ التسجيل قد يتطلب بطاقة/تحقق هوية' },
  { id: 'hetzner-cx53', name: 'Hetzner Cloud CX53', kind: 'flat', monthly: 32, specs: '16 vCPU مشتركة · 32GB رام · 320GB NVMe', role: 'خادم دائم أكبر للاختبارات وبناء المشاريع', url: 'https://console.hetzner.com/', note: 'حوالي $1.07/يوم عند التشغيل الدائم — أعلى بقليل من سقف الدولار' },
  { id: 'digitalocean-basic', name: 'DigitalOcean Basic 4GB', kind: 'flat', monthly: 24, specs: '2 vCPU · 4GB رام · 80GB SSD', role: 'بديل بسيط وموثوق للمنصة والخدمات الخفيفة', url: 'https://cloud.digitalocean.com/', note: 'افتراض $24/شهر تقريبًا؛ بلا GPU' },
  { id: 'vast-3090', name: 'Vast.ai RTX 3090', kind: 'hourly', hourly: 0.09, specs: 'GPU ‏24GB من مزودي مجتمع (السعر يتغير) · دفع بالثانية', role: 'أرخص GPU عند الطلب للاختبارات القصيرة والدفعات', url: 'https://console.vast.ai/', note: 'السعر الأدنى من قوائم متغيرة؛ رسوم نقل بيانات قد تضاف؛ الموثوقية متفاوتة' },
  { id: 'salad-a5000', name: 'Salad Cloud RTX A5000', kind: 'hourly', hourly: 0.09, specs: 'GPU ‏24GB · أسعار منخفضة تبدأ حول $0.09/ساعة حسب التوفر', role: 'بديل GPU رخيص جدًا عند توفر السعة', url: 'https://salad.com/', note: 'السعر الأدنى متتبع من السوق وقد لا يتوفر دائمًا بنفس السعر' },
  { id: 'runpod-a5000', name: 'RunPod Community RTX A5000', kind: 'hourly', hourly: 0.16, specs: 'GPU ‏24GB · بلا رسوم نقل · فوترة بالثانية', role: 'GPU جاهز خلال دقائق للنماذج والاختبارات عند الطلب', url: 'https://console.runpod.io/', note: 'أغلى قليلًا من Vast لكن أبسط وأكثر استقرارًا؛ أوقف الجهاز عند عدم الاستخدام' },
  { id: 'modal-t4', name: 'Modal (مجانًا بالائتمان أولًا)', kind: 'hourly', hourly: 0.54, specs: 'GPU خادمي T4/L4/H100 عند الطلب · $30/شهر ائتمان حوسبة مجاني', role: 'نقاط نماذج GPU بلا إدارة خادم؛ فحص سحابة CPU حي الآن على mohamadbiadsy1--aios-cpu-check-cpu-info.us-east.modal.run', url: 'https://modal.com/', note: 'متصل بحساب mohamadbiadsy1؛ GPU يتطلب إضافة وسيلة دفع في فوترة Modal (الائتمان المفتوح حاليًا $1)' },
  { id: 'kaggle-gpu', name: 'Kaggle GPU/TPU', kind: 'hourly', hourly: 0, specs: 'T4×2 ‏29GB أو TPU · حصص أسبوعية مجانية · جلسات حتى 12 ساعة', role: 'اختبارات نماذج مجانية متكررة دون أي تكلفة', url: 'https://www.kaggle.com/code', note: 'ليس خادمًا دائمًا؛ تحقق هاتفي؛ التخزين المحفوظ 20GB' },
]

function CloudTab() {
  const { settings, setSettings, pushToast } = useApp()
  const active = findCloudProfile(settings.cloudProfile)
  const [cloudStatus, setCloudStatus] = useState('')
  const [cloudChecking, setCloudChecking] = useState(false)
  const [cloudCheckedAt, setCloudCheckedAt] = useState('')
  const [offerFilter, setOfferFilter] = useState('all')
  const [budgetHours, setBudgetHours] = useState(6)
  const [dailyCap, setDailyCap] = useState(1)
  const [computeTargets, setComputeTargets] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_compute_targets_v1') || '{}') } catch { return {} } })
  const setComputeTarget = (id, status) => {
    setComputeTargets((prev) => {
      const next = { ...prev, [id]: status }
      try { localStorage.setItem('aios_compute_targets_v1', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
    pushToast(status === 'running' ? 'عُلّم الهدف كعامل — تأكد أن الخادم الفعلي يعمل من مزوده' : 'حُدّثت حالة هدف الحاسوب', 'ok')
  }
  const cloudHealth = async () => {
    setCloudChecking(true)
    const started = performance.now()
    try {
      const r = await fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout?.(6000) })
      const latency = Math.max(1, Math.round(performance.now() - started))
      setCloudCheckedAt(new Date().toLocaleTimeString('ar-EG-u-nu-latn'))
      setCloudStatus(r.ok ? `الخادم يعمل ✓ · استجابة ${latency}ms · الأصل ${window.location.origin}` : `رد الخادم: HTTP ${r.status} · ${latency}ms`)
    } catch {
      setCloudCheckedAt(new Date().toLocaleTimeString('ar-EG-u-nu-latn'))
      setCloudStatus('لا رد من الخادم على هذا الأصل — شغّل npm run dev:full محليًا أو انشر الحزمة السحابية')
    } finally { setCloudChecking(false) }
  }
  const copyDeployCommand = async () => {
    try {
      await navigator.clipboard.writeText('cd aios/deploy && docker compose up -d --build')
      pushToast('نُسخ أمر النشر', 'ok')
    } catch { pushToast('تعذّر النسخ — انسخ الأمر يدويًا', 'warn') }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-1">
          <Icon name="Cloud" size={13} className="text-sky-700" />
          <h3 className="text-[12px] font-bold text-slate-900">مسارات النماذج السحابية</h3>
          <span className="chip ms-auto">بلا مفاتيح</span>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2.5">
          كل مسار يضبط نبرة الرد وعمقه على المحرّك السحابي المدمج — لا تحتاج إدخال أي مفتاح، ويعمل حتى دون تشغيل Ollama.
        </p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          {CLOUD_PROFILES.map((p) => {
            const on = settings.cloudProfile === p.id
            return (
              <button
                key={p.id}
                onClick={() => { setSettings({ cloudProfile: p.id, provider: 'cloud' }); pushToast(`المسار السحابي: ${p.name}`, 'ok') }}
                className={`text-right p-2.5 rounded-xl border transition-all ${on ? 'border-sky-400/45 bg-sky-500/[0.12]' : 'border-black/[0.08] hover:bg-black/[0.05]'}`}
              >
                <div className="flex items-center gap-1.5 mb-0.5">
                  <Icon name={p.icon} size={12} className={on ? 'text-sky-700' : 'text-slate-500'} />
                  <span className="text-[11px] font-bold text-slate-900">{p.name}</span>
                  {on && <Icon name="Check" size={11} className="text-sky-700 ms-auto" />}
                </div>
                <p className="text-[9.5px] text-slate-500 leading-relaxed">{p.desc}</p>
              </button>
            )
          })}
        </div>
        <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
          النشط الآن: <span className="text-slate-700">{active.name}</span> — يُطبَّق تلقائياً على كل رد سحابي.
        </p>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-1">
          <Icon name="Server" size={13} className="text-emerald-700" />
          <h3 className="text-[12px] font-bold text-slate-900">الحاسوب السحابي المجاني الحالي (يبقى الآن)</h3>
          <span className="chip ms-auto">يبقى الآن</span>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
          يبقى هذا الخيار الحالي لاستضافة المنصة: <b className="text-slate-800">Oracle Cloud Always Free — VM.Standard.A1.Flex</b>،
          بحدود Always Free الرسمية الحالية (1,500 ساعة OCPU و9,000 ساعة GB شهريًا، أي عمليًا حتى 2 OCPU و12GB).
          حاسوب افتراضي ARM دائم على مدار الساعة، مناسب لواجهة AIOS وواجهاتها الخادمية على منفذ واحد.
          يحتاج بطاقة تحقق من الهوية عند إنشاء الحساب، ولا تُخصم مبالغ من الطبقة المجانية عند الالتزام بالحدود.
        </p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 mb-2" aria-label="مواصفات الحاسوب السحابي المجاني">
          {[
            ['المعالج', 'حتى 2 OCPU ARM Ampere A1'],
            ['الذاكرة', 'حتى 12GB RAM'],
            ['التخزين', 'حتى 200GB Block Volume'],
            ['النقل', 'حتى 10TB شهرياً'],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-black/[0.08] bg-slate-100 px-2.5 py-2">
              <p className="text-[9px] font-bold text-emerald-700/80">{label}</p>
              <p className="text-[10.5px] font-semibold text-slate-900 mt-0.5 leading-relaxed">{value}</p>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-black/[0.08] bg-slate-100 p-2.5 mb-2">
          <p className="text-[10px] text-slate-700 font-bold mb-1">ما الذي سيعمل عليه؟</p>
          <ul className="list-disc ps-5 space-y-1 text-[10px] text-slate-500 leading-relaxed">
            <li>واجهة المنصة المبنية (<span className="font-mono" dir="ltr">dist</span>) وخادم Express عبر <span className="font-mono" dir="ltr">/healthz</span> و<span className="font-mono" dir="ltr">/api/*</span>.</li>
            <li>حزمة النشر الجاهزة في <span className="font-mono" dir="ltr">deploy/</span>: Dockerfile متعدد المراحل + docker-compose + دليل عربي كامل.</li>
            <li>لن تستضيف السحابة: جسر التحكم بالكمبيوتر (8090)، Ollama، أو ComfyUI — هذه تبقى على جهاز المستخدم لأسباب الصلاحيات والخصوصية.</li>
            <li>قد تسترد Oracle النسخة المجانية إذا بقيت خاملة 7 أيام (CPU وشبكة وذاكرة دون 20%) — شغّل حركة حقيقية وراقب الاستخدام.</li>
            <li>بديل تطويري فقط: GitHub Codespaces (60 ساعة نواة شهريًا مجانًا) وينام عند الخمول، فلا يصلح استضافة دائمة.</li>
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={cloudHealth} disabled={cloudChecking} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/25 bg-emerald-400/[0.08] px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-400/[0.16] disabled:opacity-50"><Icon name="Activity" size={11} /> {cloudChecking ? 'جارٍ الفحص…' : 'فحص صحة الخادم الآن'}</button>
          <button type="button" onClick={copyDeployCommand} className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-black/[0.05]"><Icon name="Copy" size={11} /> نسخ أمر النشر</button>
          {cloudStatus ? <span className="text-[10.5px] text-slate-700" role="status">{cloudStatus}{cloudCheckedAt ? ` · فُحص ${cloudCheckedAt}` : ''}</span> : null}
        </div>
        <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
          نشر سريع: حساب Oracle ← إنشاء Instance‏ Ubuntu (شكل A1) ← فتح المنفذ 8787 ← تثبيت Docker ← من مجلد deploy: ‏<span className="font-mono" dir="ltr">docker compose up -d --build</span>.
          الأسرار تُضبط في بيئة الخادم فقط (<span className="font-mono" dir="ltr">.env.server.local</span>) ولا تُوضع في متغيرات الواجهة.
        </p>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-1">
          <Icon name="Cpu" size={13} className="text-amber-700" />
          <h3 className="text-[12px] font-bold text-slate-900">حواسيب أقوى مجانية للنماذج والاختبارات (طبقة ثانية)</h3>
          <span className="chip ms-auto">GPU مؤقت / ائتماني</span>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
          لا يوجد خادم دائم مجاني أقوى من Oracle للاستضافة العامة؛ الأقوى مجانًا للنماذج هو GPU مؤقت أو ائتمانات حوسبة.
          الخطة: يبقى Oracle للمنصة والاختبارات الخفيفة، وتُنقل النماذج والاختبارات الثقيلة إلى الطبقات التالية مع حفظ النتائج في تخزين المنصة.
        </p>
        <div className="grid md:grid-cols-2 gap-1.5 mb-2">
          {[
            ['Kaggle Notebooks', 'الأقوى متكررًا للاختبارات', 'T4 ×2 أو P100 مع 29GB رام، جلسات حتى 12 ساعة و20GB مخرجات محفوظة — شغّل الاختبارات بـ Save & Run All أو الجدولة، وليس خادمًا دائمًا.'],
            ['Modal', 'نقل النماذج كنقاط GPU عند الطلب', 'خطة Starter: $30/شهر ائتمان حوسبة مجاني، GPUs حتى B200/H100، تخزين دائم ونقل 1TiB — الائتمان للحوسبة فقط لا Model APIs.'],
            ['Lightning AI', 'تدريب واختبار GPU دفعات', 'حتى ~50 ساعة GPU مجانية مقاطعة من الائتمانات، 50GB تخزين دائم، وStudio مجاني يُعاد كل 4 ساعات.'],
            ['Google Colab', 'اختبارات تفاعلية سريعة', 'GPU مجاني حتى ~12 ساعة لكن الحدود غير معلنة ومتغيرة، ولا يصلح في المجاني لاستضافة أو SSH.'],
            ['Hugging Face Spaces', 'عروض نماذج عامة', 'CPU Basic: 2 vCPU و16GB و50GB، وGPU بالمنح المجتمعية أحيانًا — ينام بعد 48 ساعة خمول.'],
            ['E2B', 'صناديق اختبار CPU معزولة', 'ائتمان مرة واحدة $100، حتى 8 vCPU و8GB وساعة/جلسة في Hobby — بلا GPU، مناسب لاختبارات الكود القصيرة.'],
          ].map(([name, role, desc]) => (
            <article key={name} className="rounded-xl border border-black/[0.08] bg-slate-100 px-2.5 py-2">
              <div className="flex items-center gap-1.5">
                <h4 className="text-[11px] font-bold text-slate-900" dir="ltr">{name}</h4>
                <span className="chip ms-auto shrink-0">{role}</span>
              </div>
              <p className="text-[10px] text-slate-500 leading-relaxed mt-1">{desc}</p>
            </article>
          ))}
        </div>
        <ul className="list-disc ps-5 space-y-1 text-[10px] text-slate-500 leading-relaxed">
          <li>ائتمانات تجريبية مؤقتة فقط: AWS حتى $200 لستة أشهر، وGCP ‏$300 لتسعين يومًا (بلا GPU في التجربة المجانية)، وAzure ‏$200 لثلاثين يومًا — فعّل ميزانيات تنبيه قبل أي تشغيل.</li>
          <li>إذا نفد المجاني لاحقًا، أرخص GPU مدفوع بالثانية حاليًا في الجداول العامة: RunPod Community مثل RTX A5000 من $0.16/ساعة — مدفوع وليس مجانيًا.</li>
          <li>المعمارية المقترحة: Oracle للواجهة والاختبارات الخفيفة ← Kaggle/Lightning للاختبارات الدفعية المجدولة ← Modal لنقاط نماذج GPU عند الطلب ← حفظ كل النتائج والمخرجات في تخزين المنصة الدائم.</li>
          <li>بحث مواصفات 100GB تخزين + 50GB رام مدى الحياة: لا يوجد عرض مجاني دائم يحقق الشرطين معًا؛ أقرب دائم هو Oracle (200GB تخزين / 12GB رام)، بينما تصل خيارات الجلسات إلى رام أعلى لفترات محدودة فقط (مثل Kaggle TPU) دون تخزين دائم 100GB.</li>
          <li>المسار الأعمق لخادم كبير مجاني: منح استضافة قابلة للتجديد سنويًا (BlueServers بطلب صريح 100GB+ ورام كبير، ishosting، OSUOSL) — تتطلب مستودعًا عامًا بترخيص OSI وجمهورًا؛ AIOS محلي حاليًا بلا ترخيص/مستودع عام، فالتأهيل يتطلب النشر أولًا.</li>
        </ul>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-1">
          <Icon name="Rocket" size={13} className="text-rose-600" />
          <h3 className="text-[12px] font-bold text-slate-900">كتالوج كل الخيارات المجانية القوية حسب المدة</h3>
          <span className="chip ms-auto">{FREE_COMPUTE_OFFERS.length} خيارًا موثقًا</span>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
          مرتّبة من الأقوى عمليًا. صفِّ حسب المدة: مدى الحياة، منح قابلة للتجديد لسنوات، سنة/تجريبي، ائتمان متكرر، أو مرة واحدة.
          المواصفات والحدود من الصفحات الرسمية كما تحققت في ديسمبر 2026 — تحقق دائمًا داخل حسابك قبل الاعتماد.
        </p>
        <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="تصفية الخيارات المجانية حسب المدة">
          {[
            ['all', 'الكل الأقوى'],
            ['grant', 'منح سنوية قابلة للتجديد'],
            ['lifetime', 'مدى الحياة'],
            ['recurring', 'ائتمان متكرر شهري/أسبوعي'],
            ['year', 'سنة وتجريبي'],
            ['onetime', 'مرة واحدة'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={offerFilter === id}
              onClick={() => setOfferFilter(id)}
              className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold transition ${offerFilter === id ? 'border-rose-400/45 bg-rose-500/[0.14] text-rose-600' : 'border-black/[0.08] bg-black/[0.05] text-slate-500 hover:text-slate-900'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid md:grid-cols-2 gap-1.5">
          {FREE_COMPUTE_OFFERS.filter((o) => offerFilter === 'all' || o.cat === offerFilter).map((o) => (
            <article key={o.name} className="rounded-xl border border-black/[0.08] bg-slate-100 px-2.5 py-2">
              <div className="flex items-center gap-1.5">
                <h4 className="text-[11px] font-bold text-slate-900" dir="ltr">{o.name}</h4>
                <span className="chip ms-auto shrink-0 border-rose-300/25 bg-rose-400/[0.08] text-rose-600">{o.duration}</span>
              </div>
              <p className="text-[10px] font-bold text-emerald-700/90 mt-1" dir="auto">{o.specs}</p>
              <p className="text-[10px] text-slate-500 leading-relaxed mt-1">{o.desc}</p>
              <p className="text-[9.5px] text-amber-700/80 leading-relaxed mt-1">تنبيه: {o.caveat}</p>
            </article>
          ))}
        </div>
        {!FREE_COMPUTE_OFFERS.some((o) => offerFilter === 'all' || o.cat === offerFilter) && <p className="text-center text-[11px] text-slate-500 py-4">لا خيارات في هذه الفئة.</p>}
        <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
          أقوى خطة مجانية مركّبة: BlueServers/ishosting/OSUOSL لخادم كبير قابل للتجديد بعد نشر المشروع مفتوح المصدر ← Modal شهريًا لنقاط GPU ← Kaggle أسبوعيًا للاختبارات ← Oracle الدائم كاحتياط وتخزين.
        </p>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-1">
          <Icon name="Rocket" size={13} className="text-emerald-700" />
          <h3 className="text-[12px] font-bold text-slate-900">تشغيل الحواسيب الأربعة الأطول مدة</h3>
          <span className="chip ms-auto border-emerald-300/25 bg-emerald-400/[0.08] text-emerald-700">
            {Object.values(computeTargets).filter((s) => s === 'running').length}/4 يعمل · {Object.values(computeTargets).filter((s) => s === 'applied' || s === 'approved').length} قيد المعالجة
          </span>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
          هذه الحواسيب الأربعة الأطول مدة تُشغَّل عبر تقديمات رسمية (لا تفعيل فوري بلا حساب وقبول):
          افتح صفحة التقديم الرسمية، أكمل بياناتك، ثم حدّث الحالة هنا. يبقى Oracle الحالي مستخدمًا للمنصة إلى حين قبول أي منها.
          التأهيل المشترك: نشر AIOS بمستودع عام وترخيص OSI وجمهور وتبرير بالأرقام.
        </p>
        <div className="grid md:grid-cols-2 gap-1.5">
          {[
            { id: 'osuosl', name: 'OSU Open Source Lab', duration: 'استمراري للمؤهلين', specs: 'VM أو خادم كامل بمواصفات تُبنى حسب الحاجة', desc: 'الأعرق والأطول رسوخًا؛ يشترط ترخيص OSI ونموذج تطوير مفتوح وأثرًا ومجتمعًا نشطًا.', url: 'https://osuosl.org/services/hosting', cta: 'افتح طلب استضافة OSUOSL' },
            { id: 'blueservers', name: 'BlueServers', duration: 'سنة قابلة للتجديد سنويًا', specs: 'VPS/مخصص؛ نموذج طلب حتى قرص 250GB+ ورام كبير بتبرير', desc: 'الأسرع مراجعة (3–5 أيام) والأوضح لطلب مواصفات كبيرة بالأرقام. يتطلب منظمة/فريقًا ومشروعًا حيًا وإقرارًا علنيًا.', url: 'https://blueservers.com/free-dedicated-server', cta: 'افتح تقديم BlueServers' },
            { id: 'ishosting', name: 'ishosting Hosting for Good', duration: '12 شهرًا قابل للتجديد سنويًا', specs: 'VPS أو خادم مخصص بمواصفات تحددها المراجعة', desc: 'منحة بنية تحتية لمشاريع OSI أو منظمات غير ربحية نشطة باحتياج واضح ومجتمع ظاهر.', url: 'https://ishosting.com/en/for-good', cta: 'افتح تقديم ishosting' },
            { id: 'simafri', name: 'Simafri VPS', duration: 'طالما المشروع حي ونشط', specs: 'مُدار: 2 vCPU · 4GB رام · 50GB NVMe + نسخ ليلية', desc: 'الأبسط تأهيلًا إن نُشر المشروع بترخيص معترف به وصيانة معلنة؛ الإدارة والنسخ على المؤسسة.', url: 'https://www.simafri.com/en/free-vps-for-open-source-projects/', cta: 'افتح تقديم Simafri' },
          ].map((t) => {
            const status = computeTargets[t.id] || 'not-started'
            const statusMeta = {
              'not-started': ['لم يبدأ', 'border-black/10 bg-black/[0.05] text-slate-700'],
              applied: ['قُدّم — بانتظار المراجعة', 'border-amber-300/30 bg-amber-400/[0.10] text-amber-700'],
              approved: ['قُبل — جارٍ الإعداد', 'border-sky-300/30 bg-sky-400/[0.10] text-sky-700'],
              running: ['يعمل', 'border-emerald-300/35 bg-emerald-400/[0.12] text-emerald-700'],
            }[status]
            return (
              <article key={t.id} className="rounded-xl border border-black/[0.08] bg-slate-100 px-2.5 py-2.5">
                <div className="flex items-center gap-1.5">
                  <h4 className="text-[11px] font-bold text-slate-900" dir="ltr">{t.name}</h4>
                  <span className={`chip ms-auto shrink-0 ${statusMeta[1]}`}>{statusMeta[0]}</span>
                </div>
                <p className="text-[9.5px] font-bold text-emerald-700/85 mt-1">{t.duration} · <span dir="auto">{t.specs}</span></p>
                <p className="text-[10px] text-slate-500 leading-relaxed mt-1">{t.desc}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <a href={t.url} target="_blank" rel="noopener noreferrer" onClick={() => setComputeTarget(t.id, status === 'not-started' ? 'applied' : status)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[10.5px] font-extrabold text-[#052e22] hover:bg-emerald-300">
                    <Icon name="Rocket" size={11} /> {t.cta}
                  </a>
                  <button type="button" onClick={() => setComputeTarget(t.id, 'approved')} disabled={status === 'approved' || status === 'running'} className="rounded-lg border border-black/10 px-2 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-black/[0.05] disabled:opacity-40">قُبل طلبي</button>
                  <button type="button" onClick={() => setComputeTarget(t.id, 'running')} disabled={status === 'running'} className="rounded-lg border border-emerald-300/25 bg-emerald-400/[0.08] px-2 py-1.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-400/[0.16] disabled:opacity-40">علّم كعامل</button>
                </div>
              </article>
            )
          })}
        </div>
        <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
          تنبيه صدق: زر التقديم يفتح الصفحة الرسمية فقط — لا يُنشأ أي خادم قبل قبول المزود وتسليم بياناته. لا تعلّم «يعمل» إلا بعد استلام الخادم وتشغيله فعليًا.
        </p>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-1">
          <Icon name="Zap" size={13} className="text-amber-700" />
          <h3 className="text-[12px] font-bold text-slate-900">حواسيب جاهزة رخيصة — بسقف دولار واحد/يوم</h3>
          <span className="chip ms-auto border-amber-300/25 bg-amber-400/[0.08] text-amber-700">جاهز فورًا بعد التسجيل</span>
        </div>
        <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
          خيارات تعمل خلال دقائق بلا انتظار قبول منح، مرتبة من الأرخص. عدّل ساعات الاستخدام والسقف اليومي لترى ما يناسب ميزانيتك:
          الخوادم الثابتة الشهرية تُحسب على 30 يومًا، وخدمات GPU تُحسب بالساعات المستخدمة فعلًا (أوقفها عند انتهاء العمل).
        </p>
        <div className="flex flex-wrap items-end gap-2 mb-2">
          <label className="block">
            <span className="text-[9.5px] font-bold text-slate-500">ساعات GPU/اليوم: {budgetHours}</span>
            <input type="range" min="1" max="24" step="1" value={budgetHours} onChange={(e) => setBudgetHours(Number(e.target.value))} className="block w-44 accent-amber-400" aria-label="ساعات الاستخدام اليومية" />
          </label>
          <label className="block">
            <span className="text-[9.5px] font-bold text-slate-500">السقف اليومي ($)</span>
            <input type="number" min="0.1" max="10" step="0.1" value={dailyCap} onChange={(e) => setDailyCap(Math.max(0.1, Number(e.target.value) || 0.1))} className="field w-24 rounded-lg px-2 py-1.5 text-[11px] bg-[#ffffff]" aria-label="السقف اليومي بالدولار" />
          </label>
          <span className="text-[10px] text-slate-500">≈ ${(dailyCap * 30).toFixed(0)}/شهر كحد أقصى بالسقف الحالي</span>
        </div>
        <div className="grid md:grid-cols-2 gap-1.5">
          {CHEAP_READY_OFFERS.map((o) => {
            const dailyCost = o.kind === 'flat' ? o.monthly / 30 : o.hourly * budgetHours
            const within = dailyCost <= dailyCap + 1e-9
            const monthlyCost = o.kind === 'flat' ? o.monthly : dailyCost * 30
            return (
              <article key={o.id} className="rounded-xl border border-black/[0.08] bg-slate-100 px-2.5 py-2">
                <div className="flex items-center gap-1.5">
                  <h4 className="text-[11px] font-bold text-slate-900" dir="ltr">{o.name}</h4>
                  <span className={`chip ms-auto shrink-0 ${within ? 'border-emerald-300/30 bg-emerald-400/[0.10] text-emerald-700' : 'border-rose-300/30 bg-rose-400/[0.10] text-rose-600'}`}>
                    {within ? 'ضمن السقف' : 'فوق السقف'} · ${dailyCost.toFixed(2)}/يوم
                  </span>
                </div>
                <p className="text-[10px] text-slate-700 leading-relaxed mt-1" dir="auto">{o.specs}</p>
                <p className="text-[10px] text-slate-500 leading-relaxed mt-1">{o.role}</p>
                <p className="text-[9.5px] text-slate-500 leading-relaxed mt-1">
                  {o.kind === 'flat' ? `ثابت ≈ $${o.monthly}/شهر` : `عند الطلب $${o.hourly}/ساعة ⇒ ≈ $${monthlyCost.toFixed(0)}/شهر عند ${budgetHours} س/يوم`} · {o.note}
                </p>
                <a href={o.url} target="_blank" rel="noopener noreferrer" onClick={() => pushToast(`فُتحت بوابة ${o.name} — أكمل التسجيل والدفع هناك`, 'ok')} className="inline-flex items-center gap-1 mt-2 rounded-lg border border-amber-300/25 bg-amber-400/[0.08] px-2.5 py-1.5 text-[10.5px] font-bold text-amber-700 hover:bg-amber-400/[0.16]">
                  <Icon name="Rocket" size={11} /> افتح بوابة التسجيل
                </a>
              </article>
            )
          })}
        </div>
        <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
          توصية التشغيل بسقف $1/يوم: Hetzner CX43 ثابتًا للمنصة والاختبارات الخفيفة (≈$0.57/يوم) + Vast/RunPod GPU عند الطلب لساعات محدودة، أو Modal بائتمانه المجاني الشهري أولًا. التسجيل والدفع يتم في بوابات المزودين ببطاقتك — لا تُحفظ بيانات الدفع في المنصة أبدًا.
        </p>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex items-center gap-2 mb-2">
          <Icon name="Palette" size={13} className="text-violet-700" />
          <h3 className="text-[12px] font-bold text-slate-900">لون التمييز</h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              onClick={() => { setSettings({ accent: a.id }); pushToast('تم تغيير لون الواجهة', 'ok') }}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border transition-all ${(settings.accent || 'blue') === a.id ? 'border-white/30 bg-black/[0.05]' : 'border-black/[0.08] hover:bg-black/[0.05]'}`}
            >
              <span className="w-3.5 h-3.5 rounded-md" style={{ backgroundImage: `linear-gradient(135deg, ${a.from}, ${a.to})` }} />
              <span className="text-[10px] text-slate-800">{a.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <h3 className="text-[12px] font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
          <Icon name="Gauge" size={13} className="text-indigo-700" /> ضبط التوليد المحلي
        </h3>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10.5px] text-slate-500">درجة الإبداع</span>
          <span className="text-[10.5px] font-mono text-indigo-700">{Number(settings.temperature || 0).toFixed(2)}</span>
        </div>
        <input
          type="range" min="0" max="1.5" step="0.05"
          value={Number(settings.temperature) || 0}
          onChange={(e) => setSettings({ temperature: Number(e.target.value) })}
          className="w-full accent-indigo-500"
        />
        <div className="flex items-center justify-between mt-2">
          <span className="text-[10.5px] text-slate-500">طول السياق</span>
          <select
            value={settings.numCtx}
            onChange={(e) => setSettings({ numCtx: Number(e.target.value) })}
            className="field rounded-lg px-2 py-1 text-[10.5px] text-slate-800 bg-[#f8fafc] outline-none"
          >
            {[4096, 8192, 16384, 32768, 65536].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
    </div>
  )
}

function CapsTab({ onActivate }) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchCapabilities(query, 60), [query])
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          <Icon name="Zap" size={13} className="text-indigo-700" />
          <h3 className="text-[12px] font-bold text-slate-900">مكتبة القدرات</h3>
          <span className="chip chip-accent">{CAPABILITY_COUNT} قدرة</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 mb-2.5">
          {CAPABILITY_TABS.map((t) => (
            <div key={t.id} className="rounded-xl border border-black/[0.08] bg-black/[0.05] px-2 py-1.5">
              <div className="flex items-center gap-1.5">
                <Icon name={t.icon} size={11} className="text-indigo-700" />
                <span className="text-[10px] text-slate-700 truncate">{t.short}</span>
                <span className="text-[10px] text-slate-500 ms-auto">{t.items.length}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="field rounded-lg flex items-center gap-1.5 px-2 py-1.5 mb-2">
          <Icon name="Search" size={11} className="text-slate-500 shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن قدرة… (ترجمة، دراسة جدوى، اختبار)"
            className="bg-transparent outline-none w-full text-[11px] text-slate-800 placeholder:text-slate-500"
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-1">
          {results.map((c) => (
            <div key={c.id} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-black/[0.08] bg-black/[0.05]">
              <Icon name={c.icon} size={11} className="text-indigo-700 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] text-slate-900 truncate">{c.title}</p>
                <p className="text-[9px] text-slate-500 truncate">{c.desc}</p>
              </div>
              <button onClick={() => onActivate(c)} className="text-[9.5px] px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-700 border border-indigo-400/25">تفعيل</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function LessonsTab() {
  const { lessons, addLesson, removeLesson, pushToast } = useApp()
  const [draft, setDraft] = useState('')
  return (
    <div className="rounded-2xl border border-black/[0.08] bg-black/[0.05] p-3">
      <div className="flex items-center gap-2 mb-2">
        <Icon name="GraduationCap" size={13} className="text-amber-700" />
        <h3 className="text-[12px] font-bold text-slate-900">دروس المساعد</h3>
        <span className="chip">{lessons.length}</span>
      </div>
      <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
        كل درس هنا يُحقن في بداية المحادثات، فلا يتكرر الخطأ. أضف درساً يدوياً أو من زر التقييم تحت أي رد.
      </p>
      <div className="flex gap-1.5 mb-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key !== 'Enter' || !draft.trim()) return
            const ok = await addLesson({ lesson: draft, source: 'manual' })
            if (ok) { setDraft(''); pushToast('أُضيف الدرس', 'ok') }
          }}
          placeholder="مثال: لا تنسَ ذكر التاريخ الهجري في المواعيد"
          className="field rounded-lg flex-1 px-2 py-1.5 text-[11px] text-slate-900 outline-none"
        />
        <button
          onClick={async () => {
            if (!draft.trim()) return
            const ok = await addLesson({ lesson: draft, source: 'manual' })
            if (ok) { setDraft(''); pushToast('أُضيف الدرس', 'ok') }
          }}
          className="text-[10.5px] px-2.5 rounded-lg btn-primary text-slate-900 font-semibold"
        >
          إضافة
        </button>
      </div>
      <div className="space-y-1 max-h-[380px] overflow-y-auto scroll-thin">
        {lessons.length === 0 && <p className="text-[10.5px] text-slate-500 py-3">لا دروس بعد.</p>}
        {lessons.map((l) => (
          <div key={l.id} className="flex items-start gap-1.5 px-2 py-1.5 rounded-lg bg-[#f8fafc]/70 border border-black/[0.08]">
            <Icon name="Sparkles" size={10} className="text-amber-700/80 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] text-slate-800 leading-relaxed">{l.lesson}</p>
              {l.mistake && <p className="text-[9px] text-slate-500 truncate mt-0.5">سياق: {l.mistake}</p>}
            </div>
            <button onClick={() => removeLesson(l.id)} className="p-1 text-slate-600 hover:text-rose-600 shrink-0" title="حذف">
              <Icon name="Trash2" size={11} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ────────────────────────── الصفحة ────────────────────────── */

export default function AdminPanel() {
  const {
    settings, ollama, conversations, lessons, services, checkServices,
    pushToast, createConversation,
  } = useApp()
  const navigate = useNavigate()
  const [tab, setTab] = useState('overview')
  const [activity, setActivity] = useState([])

  const messagesCount = useMemo(
    () => conversations.reduce((s, c) => s + (c.messages?.length || 0), 0),
    [conversations],
  )

  useEffect(() => {
    checkServices()
  }, [checkServices])

  const activateCapability = (cap) => {
    createConversation({ title: `قدرة: ${cap.title}`, capabilityId: cap.id })
    navigate('/chat')
    pushToast(`تم فتح محادثة بقدرة «${cap.title}»`, 'ok')
  }

  const runHealth = async () => {
    const r = await checkServices()
    setActivity((prev) => [{
      id: `a_${Date.now()}`,
      at: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }),
      text: `فحص: Ollama ${r.ollama ? 'متاح' : 'غير متاح'} · ComfyUI ${r.comfy ? 'متاح' : 'غير متاح'} · الجسر ${r.pc ? 'متاح' : 'غير متاح'}`,
    }, ...prev].slice(0, 6))
    pushToast('اكتمل الفحص', r.ollama || r.pc ? 'ok' : 'warn')
  }

  const ep = getEndpoints()
  const ready = services.ollama

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+30px)]">
        {/* العنوان */}
        <div className="flex flex-wrap items-start gap-2 mb-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg md:text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
                <Icon name="Crown" size={16} className="text-slate-900" />
              </span>
              لوحة التحكم الإدارية
            </h1>
            <p className="text-[11px] text-slate-500 mt-1.5">
              مركز واحد لكل شيء: الملفات، النماذج، السحابة، القدرات، الدروس، والاتصال.
            </p>
          </div>
          <button onClick={runHealth} className="text-[10.5px] px-2.5 py-2 rounded-xl border border-black/10 bg-black/[0.05] hover:bg-black/[0.05] text-slate-800 flex items-center gap-1.5">
            <Icon name="Activity" size={12} /> فحص شامل
          </button>
          <button onClick={() => navigate('/status')} className="text-[10.5px] px-2.5 py-2 rounded-xl border border-black/10 bg-black/[0.05] hover:bg-black/[0.05] text-slate-800 flex items-center gap-1.5">
            <Icon name="Stethoscope" size={12} /> التشخيص
          </button>
        </div>

        {/* التبويبات */}
        <div className="flex gap-1 overflow-x-auto scroll-thin mb-3 pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-all ${
                tab === t.id ? 'grad-primary text-slate-900 border-transparent' : 'border-black/[0.08] bg-black/[0.05] text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon name={t.icon} size={12} /> {t.title}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="space-y-3 anim-fade">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Tile icon="MessageSquare" label="المحادثات" value={conversations.length} hint={`${messagesCount} رسالة`} />
              <Tile icon="Cpu" label="نماذج محلية" value={ollama.models.length} tone="text-emerald-700" hint={ready ? 'Ollama متصل' : 'غير متصل'} />
              <Tile icon="Zap" label="القدرات" value={CAPABILITY_COUNT} tone="text-violet-700" hint="في ٥ تبويبات" />
              <Tile icon="GraduationCap" label="دروس محفوظة" value={lessons.length} tone="text-amber-700" hint="تُحقن في كل محادثة" />
            </div>

            <div className="grid md:grid-cols-2 gap-2">
              <div className="admin-tile p-3">
                <h3 className="text-[12px] font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Icon name="Activity" size={12} className="text-emerald-700" /> حالة الخدمات
                </h3>
                {[
                  { key: 'ollama', label: 'Ollama — النماذج المحلية', on: services.ollama },
                  { key: 'comfy', label: 'ComfyUI — توليد الصور', on: services.comfy },
                  { key: 'pc', label: 'جسر التحكم — الأوامر', on: services.pc },
                ].map((s) => (
                  <div key={s.key} className="flex items-center gap-1.5 py-1">
                    <span className={`w-1.5 h-1.5 rounded-full ${s.on ? 'bg-emerald-400 dot-live' : 'bg-rose-400'}`} />
                    <span className="text-[10.5px] text-slate-700 flex-1">{s.label}</span>
                    <span className={`text-[9.5px] ${s.on ? 'text-emerald-700' : 'text-rose-600'}`}>{s.on ? 'متاح' : 'غير متاح'}</span>
                  </div>
                ))}
                <div className="mt-1.5 rounded-lg bg-[#f8fafc]/70 border border-black/[0.08] px-2 py-1.5">
                  <p className="text-[9px] text-slate-500 mb-0.5">عنوان Ollama المستخدم</p>
                  <p className="text-[9.5px] text-slate-700 ltr text-right truncate" dir="ltr">{ep.ollamaEffective}</p>
                  <p className="text-[9px] text-slate-500 mt-1">طريقة التمرير: {settings.relayServices || relayState() === 'active' ? 'عبر الجسر' : 'اتصال مباشر'}</p>
                </div>
              </div>

              <div className="admin-tile p-3">
                <h3 className="text-[12px] font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Icon name="Gauge" size={12} className="text-indigo-700" /> المحرّك النشط
                </h3>
                <div className="rounded-xl border border-black/[0.08] bg-[#f8fafc]/70 px-2.5 py-2 mb-2">
                  <p className="text-[9px] text-slate-500 mb-0.5">{settings.provider === 'local' ? 'نموذج محلي' : 'مسار سحابي'}</p>
                  <p className="text-[11.5px] font-bold text-slate-900 ltr text-right truncate" dir="ltr">
                    {settings.provider === 'local' ? (settings.localModel || 'لم يُختر') : findCloudProfile(settings.cloudProfile).name}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <button onClick={() => navigate('/chat')} className="text-[10px] px-2 py-1 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05]">فتح المحادثة</button>
                  <button onClick={() => navigate('/builder')} className="text-[10px] px-2 py-1 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05]">الاستوديو</button>
                  <button onClick={() => navigate('/models')} className="text-[10px] px-2 py-1 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05]">النماذج</button>
                  <button onClick={() => navigate('/pc')} className="text-[10px] px-2 py-1 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05]">الكمبيوتر</button>
                </div>
              </div>
            </div>

            <div className="admin-tile p-3">
              <h3 className="text-[12px] font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                <Icon name="ListTree" size={12} className="text-violet-700" /> آخر الفحوص
              </h3>
              {activity.length === 0
                ? <p className="text-[10.5px] text-slate-500">اضغط «فحص شامل» لتسجيل أول نتيجة.</p>
                : activity.map((a) => (
                  <div key={a.id} className="flex items-start gap-1.5 text-[10px] py-0.5">
                    <Icon name="Check" size={9} className="text-emerald-600 mt-0.5 shrink-0" />
                    <span className="text-slate-700 flex-1">{a.text}</span>
                    <span className="text-slate-600 text-[9px]">{a.at}</span>
                  </div>
                ))}
            </div>
          </div>
        )}

        {tab === 'files' && <div className="anim-fade"><FilesTab pushToast={pushToast} /></div>}
        {tab === 'models' && <div className="anim-fade"><ModelsTab pushToast={pushToast} /></div>}
        {tab === 'cloud' && <div className="anim-fade"><CloudTab /></div>}
        {tab === 'caps' && <div className="anim-fade"><CapsTab onActivate={activateCapability} /></div>}
        {tab === 'lessons' && <div className="anim-fade"><LessonsTab /></div>}
        {tab === 'connect' && <div className="anim-fade"><QuickConnect onDone={() => setTab('overview')} /></div>}
        {tab === 'team' && (
          <div className="anim-fade admin-tile p-5">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl grad-primary flex items-center justify-center shrink-0"><Icon name="Users" size={18} className="text-slate-900" /></span>
              <div>
                <h3 className="font-bold text-slate-900">الفريق والصلاحيات — غير مفعّل بعد</h3>
                <p className="text-[11px] leading-relaxed text-slate-500 mt-1">
                  كان نظام الفرق السابق يعتمد على منصة الاستضافة القديمة ولا يعمل في هذا النشر المستقل،
                  لذلك عُطّل التبويب بدل عرض أدوات معطّلة. حسابات Supabase الحالية شخصية (كل مستخدم يرى بياناته فقط).
                  لبناء فرق حقيقية لاحقًا يلزم مخطط عضويات جديد بسياسات RLS على Supabase.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
