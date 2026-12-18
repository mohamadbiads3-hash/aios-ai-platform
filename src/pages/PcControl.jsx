import { useCallback, useEffect, useRef, useState } from 'react'
import ControlDeck from '../components/ControlDeck'
import { PcBoosters } from '../components/boosters/PcModelsBoost'
import QuickConnect from '../components/QuickConnect'
import Icon from '../components/Icon'
import { pcInfo, pcPing, pcDo, pcExec, pcFile, comfyPing, comfyGenerate, ollamaTags, ollamaChat, ollamaPs, ollamaUnload } from '../engine'
import { detectDeviceProfile, assessModel, recommendModel, getMemoryMode, FIT_TIERS } from '../lib/deviceProfile'
import { useApp } from '../hooks/useAppState'
import { saveBlobFile } from '../fileExport'
import { http } from '../lib/http'

const COMFY_DIR = 'C:\\Users\\000\\Documents\\comfy\\ComfyUI'
const COMFY_MODEL_NOTE = 'flux1-schnell-fp8.safetensors'

export default function PcControl() {
  const { pushToast, settings, setSettings } = useApp()
  const [online, setOnline] = useState(false)
  const [info, setInfo] = useState(null)
  const [checking, setChecking] = useState(false)
  const [showSetup, setShowSetup] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [actionLog, setActionLog] = useState('')
  const [comfyOnline, setComfyOnline] = useState(false)
  const [comfyModels, setComfyModels] = useState([])
  const [imgPrompt, setImgPrompt] = useState('')
  const [imgUrl, setImgUrl] = useState('')
  const [comfyBusy, setComfyBusy] = useState('')
  const [clipHistory, setClipHistory] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_clip_history') || '[]') } catch { return [] } })
  const [schedTime, setSchedTime] = useState('22:00')
  const [schedAction, setSchedAction] = useState('lock')
  // التحكم المرئي بالشاشة والفأرة
  const [viewShot, setViewShot] = useState('')
  const [shotGallery, setShotGallery] = useState([])
  const [screenSize, setScreenSize] = useState(null)
  const [clickMode, setClickMode] = useState('single')
  const [dragStart, setDragStart] = useState(null)
  const [hoverPoint, setHoverPoint] = useState(null)
  const [liveView, setLiveView] = useState(false)
  const [bigCursor, setBigCursor] = useState(false)
  const [cropStart, setCropStart] = useState(null)
  const [shotZoom, setShotZoom] = useState(1)
  const [cursorMark, setCursorMark] = useState(null)
  const [autoShot, setAutoShot] = useState(false)
  const [glideSpeed, setGlideSpeed] = useState(() => { try { return Number(localStorage.getItem('aios_glide_ms') || 650) || 650 } catch { return 650 } })
  const [appList, setAppList] = useState([])
  const [appQuery, setAppQuery] = useState('')
  const [recentList, setRecentList] = useState([])
  const [macros, setMacros] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_deck_macros') || '[]') } catch { return [] } })
  useEffect(() => {
    const reload = () => { try { setMacros(JSON.parse(localStorage.getItem('aios_deck_macros') || '[]')) } catch { setMacros([]) } }
    window.addEventListener('aios-macros-changed', reload)
    return () => window.removeEventListener('aios-macros-changed', reload)
  }, [])
  const [winList, setWinList] = useState([])
  const [mouseXY, setMouseXY] = useState({ x: '', y: '' })
  const [typeText, setTypeText] = useState('')
  const [a11y, setA11y] = useState(null)

  const pushClipHistory = (text) => {
    if (!String(text || '').trim()) return
    const next = [String(text), ...clipHistory.filter((x) => x !== text)].slice(0, 20)
    setClipHistory(next)
    try { localStorage.setItem('aios_clip_history', JSON.stringify(next)) } catch { /* quota */ }
  }
  const comfyHost = settings.comfyHost || 'http://localhost:8188'

  const checkConnection = useCallback(async () => {
    setChecking(true)
    try {
      const connected = await pcPing()
      setOnline(connected)
      if (connected) {
        try { setInfo(await pcInfo()) } catch { setInfo(null) }
      } else {
        setInfo(null)
      }
      return connected
    } catch {
      setOnline(false)
      setInfo(null)
      return false
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    let mounted = true
    checkConnection().then((connected) => {
      if (mounted && connected) setShowSetup(false)
    })
    return () => { mounted = false }
  }, [checkConnection])

  const refreshComfy = useCallback(async () => {
    const ok = await comfyPing().catch(() => false)
    setComfyOnline(ok)
    if (ok) {
      try {
        const res = await fetch(`${comfyHost.replace(/\/$/, '')}/object_info`)
        const data = await res.json()
        const ck = data?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0]
        const unet = data?.UNETLoader?.input?.required?.unet_name?.[0]
        const list = [...(Array.isArray(ck) ? ck : []), ...(Array.isArray(unet) ? unet : [])]
        setComfyModels(list.slice(0, 12))
      } catch { setComfyModels([]) }
    } else {
      setComfyModels([])
    }
    return ok
  }, [comfyHost])

  useEffect(() => { refreshComfy() }, [refreshComfy])

  const execOut = async (cmd) => {
    const r = await pcExec(cmd, undefined, { shell: info?.platform === 'win32' ? 'powershell.exe' : undefined })
    const out = String(r.output || '').trim()
    return out || `تم (exit ${r.code})`
  }
  const doOut = async (payload) => {
    const r = await pcDo(payload)
    if (payload.op === 'clip.get') return r.text || '(الحافظة فارغة)'
    if (payload.op === 'screen.info') return JSON.stringify(r.screen || r, null, 2)
    if (payload.op === 'shot.capture') {
      if (r.dataUrl) { setImgUrl(r.dataUrl); return 'التُقطت الشاشة — تظهر في قسم صورة ComfyUI بالأسفل كمعاينة' }
      return r.note || 'اكتمل طلب اللقطة دون صورة'
    }
    return r.note || JSON.stringify(r, null, 2)
  }
  const promptFor = (label, def = '') => {
    const v = window.prompt(label, def)
    return v == null || !String(v).trim() ? null : String(v).trim()
  }
  const runAction = async (label, fn) => {
    if (busyAction) return
    setBusyAction(label)
    try {
      const out = await fn()
      setActionLog(typeof out === 'string' ? out.slice(0, 4000) : JSON.stringify(out, null, 2)?.slice(0, 4000) || 'تم التنفيذ بنجاح')
      pushToast(`${label}: تم`, 'ok')
    } catch (err) {
      const msg = err?.message || String(err)
      setActionLog(`خطأ في «${label}»: ${msg}`)
      pushToast(`تعذّر: ${label} — ${String(msg).slice(0, 120)}`, 'warn')
    } finally {
      setBusyAction('')
    }
  }
  const confirmFor = (msg) => window.confirm(msg)
  const launchApp = (name) => doOut({ op: 'app.launch', name })

  /**
   * مهمة معقدة متسلسلة عبر الجسر: اكتشاف قدرات الجهاز الحقيقية (RAM/VRAM/CPU)
   * ← جرد نماذج Ollama وتقييم ملاءمة كل منها ← اختيار الأنسب وتطبيقه في الإعدادات
   * ← توليد تجريبي قصير بسياق آمن مع قياس زمنه ← قراءة بصمة الذاكرة الفعلية (api/ps)
   * ← تحرير النموذج من الذاكرة حتى لا يبقى مضغوطًا على الجهاز.
   */
  const runDeviceFitTask = async () => {
    if (!online) throw new Error('جسر التحكم غير متصل — شغّله أولاً من بطاقة الاتصال أعلاه')
    const platform = info?.platform || (/Win/i.test(navigator.userAgent || '') ? 'win32' : 'linux')
    const lines = []
    lines.push('① اكتشاف قدرات الجهاز عبر الجسر…')
    const device = await detectDeviceProfile({
      platform,
      exec: async (cmd) => {
        const r = await pcExec(cmd, undefined, { shell: platform === 'win32' ? 'powershell.exe' : undefined })
        return String(r.output || '')
      },
    })
    lines.push(`   المعالج: ${device.cpuName || 'غير معروف'} · ‎${device.cores || '—'}‎ خيطًا`)
    lines.push(`   RAM: ‎${device.ramGB || '—'}‎ ج.ب كلّية · حر الآن ‎${device.freeRamGB ?? '—'}‎ ج.ب`)
    lines.push(`   كرت الشاشة: ${device.gpuName || 'غير معروف'} · VRAM ‏‎${device.vramGB || '—'}‎ ج.ب · حر ‎${device.freeVramGB ?? '—'}‎ ج.ب`)
    lines.push(`   المصدر: ${device.source === 'bridge' ? 'قياس حقيقي من الجهاز' : 'المتصفح فقط'} · وضع الذاكرة: ${getMemoryMode()}`)

    lines.push('② جرد نماذج Ollama وتقييم ملاءمة كل منها…')
    const models = await ollamaTags()
    if (!models.length) throw new Error('Ollama لا يرد أو لا توجد نماذج مثبتة — افتح مركز النماذج ونزّل نموذجًا.')
    const numCtxPref = settings.numCtx || 8192
    for (const m of models) {
      const a = assessModel(m, device, { numCtx: numCtxPref })
      lines.push(`   · ${m.name}: ${FIT_TIERS[a.tier].label} (~${a.footprint?.totalGB ?? '—'} ج.ب عند سياق ${numCtxPref.toLocaleString('en-US')})`)
    }

    lines.push('③ اختيار الأنسب لجهازك وتطبيقه…')
    const rec = recommendModel(models, device, { numCtx: numCtxPref })
    if (!rec.model) throw new Error(rec.reason)
    lines.push(`   ← ${rec.reason}`)
    setSettings({ provider: 'local', localModel: rec.model.name, numCtx: Math.min(numCtxPref, rec.assessment.recommendedCtx || numCtxPref) })

    lines.push(`④ توليد تجريبي قصير بسياق آمن (${Math.min(numCtxPref, rec.assessment.recommendedCtx || numCtxPref).toLocaleString('en-US')} رمز)…`)
    const started = Date.now()
    const reply = await ollamaChat({
      model: rec.model.name,
      modelMeta: rec.model,
      device,
      temperature: 0.2,
      numCtx: Math.min(4096, rec.assessment.recommendedCtx || 4096),
      messages: [{ role: 'user', content: 'اكتب جملة واحدة قصيرة بالعربية تؤكد أنك تعمل الآن على هذا الحاسوب.' }],
    })
    lines.push(`   الرد (${((Date.now() - started) / 1000).toFixed(1)}ث): ${String(reply || '').trim().slice(0, 160)}`)

    lines.push('⑤ قراءة البصمة الفعلية في الذاكرة ثم التحرير…')
    const ps = await ollamaPs().catch(() => [])
    const loaded = ps.find((p) => p.name === rec.model.name)
    if (loaded) {
      const gb = (n) => (n ? `${(n / 1e9).toFixed(2)} ج.ب` : '—')
      lines.push(`   محمّل فعليًا: RAM/مجموع ‎${gb(loaded.size)}‎ · VRAM ‏‎${gb(loaded.vram)}‎`)
    } else {
      lines.push('   لم يظهر النموذج في api/ps بعد التوليد (قد يكون فُرّغ تلقائيًا).')
    }
    const freed = await ollamaUnload(rec.model.name).catch(() => false)
    lines.push(freed ? '   حُرّر النموذج من الذاكرة — الجهاز عاد كما كان قبل الاختبار.' : '   تعذّر تأكيد التحرير الفوري؛ سيُفرغ Ollama النموذج بعد مهلة keep_alive.')
    lines.push('تم: النموذج الأنسب لجهازك مطبق الآن في المحادثة والإعدادات بسياق آمن.')
    return lines.join('\n')
  }

  /* ── التحكم المرئي: لقطة شاشة تفاعلية (نقر/سحب/تمرير على الصورة نفسها) ── */
  const refreshScreenInfo = async () => {
    const r = await pcDo({ op: 'screen.info' })
    if (r.screen?.width) setScreenSize({ w: r.screen.width, h: r.screen.height })
    return r.screen
  }
  const captureView = async () => {
    const r = await pcDo({ op: 'shot.capture' })
    if (r.dataUrl) {
      setViewShot(r.dataUrl)
      if (!screenSize) await refreshScreenInfo().catch(() => {})
      return 'التُقطت الشاشة — انقر أي نقطة في الصورة لتنفيذ نمط النقر المختار عليها'
    }
    throw new Error(r.note || 'تعذّرت اللقطة (قد تكون الصورة أكبر من حد العرض)')
  }
  const burstCapture = async () => {
    const shots = []
    for (let i = 0; i < 5; i += 1) {
      const r = await pcDo({ op: 'shot.capture' }).catch(() => null)
      if (r?.dataUrl) shots.push(r.dataUrl)
      await new Promise((res) => setTimeout(res, 700))
    }
    if (!shots.length) throw new Error('تعذّرت اللقطات المتسلسلة')
    setShotGallery((prev) => [...shots, ...prev].slice(0, 15))
    setViewShot(shots[shots.length - 1])
    return `التُقطت ${shots.length} لقطات متسلسلة — في المعرض أسفل الصورة`
  }
  const pointFromEvent = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = (e.clientX - rect.left) / rect.width
    const relY = (e.clientY - rect.top) / rect.height
    const w = screenSize?.w || e.currentTarget.naturalWidth || 1920
    const h = screenSize?.h || e.currentTarget.naturalHeight || 1080
    return { x: Math.max(0, Math.round(relX * w)), y: Math.max(0, Math.round(relY * h)) }
  }
  const glideTo = async (x, y, duration) => {
    const d = duration ?? (() => { try { const v = Number(localStorage.getItem('aios_glide_ms') || 0); return v >= 200 && v <= 3000 ? v : 550 } catch { return 550 } })()
    try { await pcDo({ op: 'mouse.glide', x, y, duration: d }) } catch { try { await pcDo({ op: 'mouse.move', x, y }) } catch { /* تجاهل */ } }
  }
  const recaptureAfter = async () => {
    if (!autoShot) return
    try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setViewShot(r.dataUrl) } catch { /* تجاهل */ }
  }
  const onShotClick = async (e) => {
    if (!online || busyAction) return
    const pt = pointFromEvent(e)
    if (clickMode === 'crop') {
      if (!cropStart) {
        setCropStart(pt)
        pushToast(`ركن اللقطة الأول: (${pt.x}, ${pt.y}) — انقر الركن المقابل الآن`, 'info')
        return
      }
      const from = cropStart
      setCropStart(null)
      const x = Math.min(from.x, pt.x); const y = Math.min(from.y, pt.y)
      const w = Math.abs(pt.x - from.x); const h = Math.abs(pt.y - from.y)
      if (w < 20 || h < 20) { pushToast('المنطقة صغيرة جدًا — كبّر التحديد', 'warn'); return }
      await runAction('لقطة منطقة محددة', async () => {
        const r = await pcDo({ op: 'shot.capture', x, y, w, h })
        if (!r?.dataUrl) throw new Error(r?.note || 'تعذّرت لقطة المنطقة')
        setViewShot(r.dataUrl)
        setShotGallery((prev) => [r.dataUrl, ...prev].slice(0, 15))
        return `قُصّت المنطقة (${x}, ${y}) بحجم ${w}×${h} — تظهر الآن مكبرة`
      })
      return
    }
    if (clickMode === 'drag') {
      if (!dragStart) {
        setDragStart(pt)
        pushToast(`نقطة بداية السحب: (${pt.x}, ${pt.y}) — انقر نقطة النهاية الآن`, 'info')
        return
      }
      const from = dragStart
      setDragStart(null)
      await runAction('سحب مرئي على الشاشة', async () => {
        await glideTo(from.x, from.y, 600)
        await pcDo({ op: 'mouse.drag', x1: from.x, y1: from.y, x2: pt.x, y2: pt.y })
        return `سُحب من (${from.x}, ${from.y}) إلى (${pt.x}, ${pt.y})`
      })
      await recaptureAfter()
      return
    }
    if (clickMode === 'scroll') {
      await runAction('تمرير عند النقطة', async () => {
        await glideTo(pt.x, pt.y, 550)
        await pcDo({ op: 'mouse.scroll', delta: -3 })
        return `مُرِّر للأسفل عند (${pt.x}, ${pt.y})`
      })
      try { const r = await pcDo({ op: 'shot.capture' }); if (r?.dataUrl) setViewShot(r.dataUrl) } catch { /* تجاهل */ }
      return
    }
    await runAction('نقر على الشاشة', async () => {
      await glideTo(pt.x, pt.y, 550)
      await pcDo({ op: 'mouse.click', button: clickMode === 'right' ? 'right' : 'left', count: clickMode === 'double' ? 2 : 1 })
      return `نُقر (${pt.x}, ${pt.y}) — ${clickMode === 'double' ? 'نقر مزدوج' : clickMode === 'right' ? 'نقر أيمن (قائمة سياقية)' : 'نقر أيسر'}`
    })
    await recaptureAfter()
  }
  useEffect(() => {
    if (!liveView) return undefined
    let stopped = false
    const tick = async () => {
      try {
        const r = await pcDo({ op: 'shot.capture' })
        if (r.dataUrl && !stopped) setViewShot(r.dataUrl)
      } catch { /* تجاهل لقطة فاشلة أثناء البث */ }
    }
    tick()
    const timer = setInterval(tick, 2000)
    return () => { stopped = true; clearInterval(timer) }
  }, [liveView])

  const loadWindows = async () => {
    const r = await pcDo({ op: 'window.list' })
    const list = Array.isArray(r.windows) ? r.windows : []
    setWinList(list)
    return list.length ? `وُجدت ${list.length} نافذة مفتوحة — أزرار التركيز والإغلاق بجانب كل واحدة` : 'لا نوافذ مرئية حاليًا'
  }

  const flattenA11y = (node, out = []) => {
    if (!node) return out
    if (Array.isArray(node.actions) && node.actions.length) out.push(node)
    for (const c of node.children || []) flattenA11y(c, out)
    return out
  }
  const loadA11y = async () => {
    const r = await pcDo({ op: 'a11y.tree', depth: 4, maxNodes: 140 })
    if (!r.tree) throw new Error('لم تُقرأ شجرة عناصر النافذة الأمامية')
    const flat = flattenA11y(r.tree)
    setA11y({ tree: r.tree, pid: r.pid, hwnd: r.hwnd, windowName: r.window, flat })
    return `قُرئت عناصر «${r.window || 'النافذة الأمامية'}» (${r.count} عنصرًا — ${flat.length} قابل للضغط مباشرة أدناه)`
  }
  const A11Y_ACTION_LABELS = { invoke: 'ضغط', toggle: 'تبديل', select: 'اختيار', expand: 'توسيع', collapse: 'طي', setValue: 'ضع قيمة' }
  const invokeA11y = async (node, action) => {
    const win = winList.find((w) => Number(w.pid) === Number(a11y?.pid))
    const app = win?.app || promptFor('اسم عملية النافذة (مثال: notepad)')
    if (!app) throw new Error('أُلغي')
    let value
    if (action === 'setValue') {
      value = promptFor('القيمة المراد وضعها في هذا الحقل')
      if (value == null) throw new Error('أُلغي')
    }
    return runAction(`UI: ${A11Y_ACTION_LABELS[action] || action}`, async () => {
      await pcDo({ op: 'a11y.invoke', pid: a11y.pid, hwnd: a11y.hwnd, app, target: node.id, action, expectedName: node.name || '', automationId: node.automationId || '', controlType: node.controlType || '', ...(action === 'setValue' ? { value } : {}) })
      return `نُفّذ «${A11Y_ACTION_LABELS[action] || action}» على «${node.name || node.controlType}»`
    })
  }

  const launchComfy = async () => {
    const cmd = `if (Test-Path '${COMFY_DIR}\\main.py') { Start-Process python -ArgumentList "--listen 127.0.0.1 --port 8188 --enable-cors-header *" -WorkingDirectory "${COMFY_DIR}"; 'started' } else { 'NOT_FOUND ${COMFY_DIR}' }`
    const out = await execOut(cmd)
    if (String(out).includes('NOT_FOUND')) throw new Error(`لم أجد ComfyUI في ${COMFY_DIR} — عدّل مسار التشغيل من مركز الاتصال والتشخيص`)
    for (let i = 0; i < 10; i += 1) {
      await new Promise((r) => setTimeout(r, 3000))
      if (await refreshComfy()) return `ComfyUI يعمل الآن على ${comfyHost} (بعد ${i + 1} محاولة فحص)`
    }
    return `${out}\nComfyUI قيد الإقلاع لكنه لم يرد بعد على ${comfyHost} — انتظر ثم اضغط «فحص جديد».`
  }
  const stopComfy = async () => {
    const out = await execOut(`Get-NetTCPConnection -LocalPort 8188 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force; "stopped $_" }`)
    await refreshComfy()
    return out || 'لا عملية تستمع على 8188'
  }
  const generateTestImage = async () => {
    if (!imgPrompt.trim()) { pushToast('اكتب وصف الصورة أولًا', 'warn'); return }
    setComfyBusy('gen')
    try {
      const url = await comfyGenerate(imgPrompt.trim(), {})
      setImgUrl(url)
      pushToast('وُلّدت الصورة بنموذج جهازك المحلي', 'ok')
    } catch (err) {
      pushToast(`تعذّر التوليد: ${err?.message || 'خطأ'}`, 'warn')
    } finally {
      setComfyBusy('')
    }
  }

  const GROUPS = [
    {
      title: 'النظام', icon: 'Settings',
      actions: [
        { label: 'معلومات النظام', icon: 'Info', run: () => execOut('$env:COMPUTERNAME; [System.Environment]::OSVersion.VersionString; "user: $env:USERNAME"') },
        { label: 'المعالج والرام', icon: 'Cpu', run: () => execOut('Get-CimInstance Win32_Processor | Select-Object -ExpandProperty Name; Get-CimInstance Win32_PhysicalMemory | Measure-Object -Property Capacity -Sum | ForEach-Object { "RAM GB: " + [Math]::Round($_.Sum/1GB,1) }') },
        { label: 'الأقراص والمساحات', icon: 'HardDrive', run: () => execOut('Get-PSDrive -PSProvider FileSystem | ForEach-Object { "$($_.Name): free $([Math]::Round($_.Free/1GB,1)) GB / used $([Math]::Round($_.Used/1GB,1)) GB" }') },
        { label: 'البطارية', icon: 'Zap', run: () => execOut('Get-CimInstance Win32_Battery | ForEach-Object { "Battery: $($_.EstimatedChargeRemaining)% status=$($_.BatteryStatus)" }') },
        { label: 'وقت التشغيل', icon: 'Clock', run: () => execOut('$os = Get-CimInstance Win32_OperatingSystem; "boot: $($os.LastBootUpTime)`nuptime: " + [string]([DateTime]::Now - $os.LastBootUpTime)') },
        { label: 'إصدار Windows', icon: 'Info', run: () => execOut('[System.Environment]::OSVersion.VersionString; (Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion").DisplayVersion') },
        { label: 'البرامج المثبتة', icon: 'Layout', run: () => execOut('Get-ItemProperty "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*" -ErrorAction SilentlyContinue | Where-Object DisplayName | Select-Object -First 40 -ExpandProperty DisplayName') },
        { label: 'برامج بدء التشغيل', icon: 'Rocket', run: () => execOut('Get-CimInstance Win32_StartupCommand | Select-Object -First 25 | ForEach-Object { "$($_.Name) — $($_.Command)" }') },
        { label: 'وضع الطاقة: توفير', icon: 'Leaf', run: () => execOut('powercfg -setactive a1841308-3541-4fab-b546-fcc2215a8768; "power saver on"') },
        { label: 'وضع الطاقة: عالي الأداء', icon: 'Zap', run: () => execOut('powercfg -setactive 8c5e7fda-e8b2-4a96-9a74-0d65b7a166bb; "high performance on"') },
        { label: 'كتم/إلغاء الصوت', icon: 'VolumeX', run: () => doOut({ op: 'key.press', keys: 'mute' }) },
        { label: 'صحة الأقراص', icon: 'HardDrive', run: () => execOut('Get-PhysicalDisk | ForEach-Object { $d = $_; $wear = ""; try { $wear = (Get-StorageReliabilityCounter -PhysicalDisk $d -ErrorAction Stop).Wear } catch {}; "$($d.FriendlyName) — الحالة: $($d.HealthStatus) — الحرارة/الاستعمال: $wear" }') },
      ],
    },
    {
      title: 'الطاقة', icon: 'Power',
      actions: [
        { label: 'قفل الشاشة', icon: 'Lock', run: () => doOut({ op: 'sys.power', action: 'lock' }) },
        { label: 'سكون', icon: 'Moon', run: () => doOut({ op: 'sys.power', action: 'sleep' }) },
        { label: 'إعادة تشغيل', icon: 'RefreshCw', run: () => { if (!confirmFor('سيُعاد تشغيل الكمبيوتر خلال 5 ثوانٍ. متابعة؟')) throw new Error('أُلغي من المستخدم'); return doOut({ op: 'sys.power', action: 'restart' }) } },
        { label: 'إيقاف تشغيل', icon: 'Power', run: () => { if (!confirmFor('سيُوقف الكمبيوتر خلال 5 ثوانٍ. متابعة؟')) throw new Error('أُلغي من المستخدم'); return doOut({ op: 'sys.power', action: 'shutdown' }) } },
        { label: 'إعادة بعد دقيقة', icon: 'Clock', run: () => { if (!confirmFor('إعادة تشغيل بعد 60 ثانية؟')) throw new Error('أُلغي من المستخدم'); return execOut('shutdown /r /t 60') } },
        { label: 'إلغاء إيقاف مجدول', icon: 'X', run: () => execOut('shutdown /a') },
        { label: 'خطط الطاقة', icon: 'Zap', run: () => execOut('powercfg /L') },
        { label: 'خطة الطاقة النشطة', icon: 'Activity', run: () => execOut('powercfg /GETACTIVESCHEME') },
      ],
    },
    {
      title: 'الشاشة والعرض', icon: 'Monitor',
      actions: [
        { label: 'لقطة شاشة', icon: 'Camera', run: () => doOut({ op: 'shot.capture' }) },
        { label: 'أبعاد الشاشة', icon: 'Monitor', run: () => doOut({ op: 'screen.info' }) },
        { label: 'إطفاء الشاشة', icon: 'Moon', run: () => execOut('Add-Type -Namespace Win32 -Name Native -MemberDefinition "[DllImport(\\"user32.dll\\")] public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, int wParam, int lParam);"; [Win32.Native]::SendMessage([IntPtr]::FFFF, 0x112, 0xF170, 2) | Out-Null; "sent"') },
        { label: 'السطوع +', icon: 'Zap', run: () => execOut('$b = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop; $cur = (Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness).CurrentBrightness; $b.WmiSetBrightness(1, [Math]::Min(100, $cur + 15)); "brightness set"') },
        { label: 'السطوع −', icon: 'Zap', run: () => execOut('$b = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop; $cur = (Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness).CurrentBrightness; $b.WmiSetBrightness(1, [Math]::Max(0, $cur - 15)); "brightness set"') },
        { label: 'الوضع الليلي', icon: 'Moon', run: () => execOut('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name AppsUseLightTheme -Value 0; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name SystemUsesLightTheme -Value 0; "dark mode set"') },
        { label: 'الوضع النهاري', icon: 'Zap', run: () => execOut('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name AppsUseLightTheme -Value 1; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name SystemUsesLightTheme -Value 1; "light mode set"') },
        { label: 'مكبّر الشاشة', icon: 'Search', run: () => launchApp('magnify.exe') },
      ],
    },
    {
      title: 'التطبيقات', icon: 'Rocket',
      actions: [
        { label: 'المفكرة', icon: 'FileText', run: () => launchApp('notepad.exe') },
        { label: 'الآلة الحاسبة', icon: 'Calculator', run: () => launchApp('calc.exe') },
        { label: 'الرسام', icon: 'Palette', run: () => launchApp('mspaint.exe') },
        { label: 'مستكشف الملفات', icon: 'FolderOpen', run: () => launchApp('explorer.exe') },
        { label: 'موجه الأوامر', icon: 'Terminal', run: () => launchApp('cmd.exe') },
        { label: 'PowerShell', icon: 'Terminal', run: () => launchApp('powershell.exe') },
        { label: 'متصفح Chrome', icon: 'Globe', run: () => launchApp('chrome.exe') },
        { label: 'تطبيق مخصص…', icon: 'Plus', run: () => { const name = promptFor('اسم البرنامج أو مساره (مثال: notepad أو chrome)'); if (!name) throw new Error('أُلغي'); return doOut({ op: 'app.launch', name }) } },
      ],
    },
    {
      title: 'الملفات', icon: 'FolderOpen',
      actions: [
        { label: 'مجلد التنزيلات', icon: 'Download', run: () => execOut('Start-Process explorer.exe -ArgumentList "$env:USERPROFILE\\Downloads"; "opened"') },
        { label: 'مجلد المستندات', icon: 'FileText', run: () => execOut('Start-Process explorer.exe -ArgumentList "$env:USERPROFILE\\Documents"; "opened"') },
        { label: 'مجلد الصور', icon: 'Image', run: () => execOut('Start-Process explorer.exe -ArgumentList "$env:USERPROFILE\\Pictures"; "opened"') },
        { label: 'تفريغ سلة المحذوفات', icon: 'Trash2', run: () => { if (!confirmFor('تفريغ سلة المحذوفات نهائيًا؟')) throw new Error('أُلغي من المستخدم'); return execOut('Clear-RecycleBin -Force -ErrorAction SilentlyContinue; "emptied"') } },
        { label: 'تنظيف المؤقتات', icon: 'Zap', run: () => { if (!confirmFor('حذف محتويات مجلد TEMP المؤقت؟')) throw new Error('أُلغي من المستخدم'); return execOut('Remove-Item "$env:TEMP\\*" -Recurse -Force -ErrorAction SilentlyContinue; "cleaned"') } },
        { label: 'البحث عن ملفات…', icon: 'Search', run: async () => { const folder = promptFor('المجلد للبحث فيه', 'C:\\Users\\000\\Downloads'); if (!folder) throw new Error('أُلغي'); const name = promptFor('اسم الملف أو نمطه (مثال: *.pdf)', '*.pdf'); if (!name) throw new Error('أُلغي'); return execOut(`Get-ChildItem -Path '${folder.replace(/'/g, "''")}' -Recurse -Filter '${name.replace(/'/g, "''")}' -ErrorAction SilentlyContinue | Select-Object -First 40 -ExpandProperty FullName`) } },
        { label: 'قائمة ملفات مجلد…', icon: 'Files', run: async () => { const path = promptFor('مسار المجلد', 'C:\\Users\\000\\Downloads'); if (!path) throw new Error('أُلغي'); const r = await pcFile({ action: 'list', path }); return (r.entries || []).slice(0, 40).map((e) => `${e.dir ? '📁' : '📄'} ${e.name}`).join('\n') || 'المجلد فارغ.' } },
        { label: 'إنشاء مجلد…', icon: 'FolderPlus', run: async () => { const path = promptFor('مسار المجلد الجديد كاملًا', 'C:\\Users\\000\\Documents\\مجلد جديد'); if (!path) throw new Error('أُلغي'); const r = await pcFile({ action: 'mkdir', path }); return `تم إنشاء ${r.path || path}` } },
      ],
    },
    {
      title: 'العمليات والشبكة', icon: 'Activity',
      actions: [
        { label: 'أعلى العمليات ذاكرة', icon: 'Activity', run: () => execOut('Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 15 | ForEach-Object { "$($_.ProcessName) pid=$($_.Id) $([Math]::Round($_.WorkingSet64/1MB,1)) MB" }') },
        { label: 'أعلى العمليات معالجًا', icon: 'Cpu', run: () => execOut('Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne "_Total" -and $_.Name -ne "Idle" } | Sort-Object PercentProcessorTime -Descending | Select-Object -First 12 | ForEach-Object { "$($_.Name) pid=$($_.IDProcess) CPU=$($_.PercentProcessorTime)%" }') },
        { label: 'اتصالات الشبكة النشطة', icon: 'Globe', run: () => execOut('Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue | Group-Object OwningProcess | Sort-Object Count -Descending | Select-Object -First 12 | ForEach-Object { $n = try { (Get-Process -Id ([int]$_.Name) -ErrorAction Stop).ProcessName } catch { "?" }; "$n pid=$($_.Name) — $($_.Count) اتصالًا" }') },
        { label: 'اتصالات مع الدول', icon: 'Earth', run: async () => { const raw = await execOut("Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue | Where-Object { $_.RemoteAddress -notlike '127.*' -and $_.RemoteAddress -notlike '::1' -and $_.RemoteAddress -notlike 'fe80:*' } | Group-Object RemoteAddress | Sort-Object Count -Descending | Select-Object -First 6 | ForEach-Object { $_.Name }"); const ips = [...new Set(String(raw).split(/\r?\n/).map((s) => s.trim()).filter((s) => /^\d+\.\d+\.\d+\.\d+$/.test(s)))].slice(0, 6); if (!ips.length) return 'لا اتصالات خارجية نشطة'; const lines = []; for (const ip of ips) { try { const g = await http.getJSON(`http://ip-api.com/json/${ip}?fields=country,city,org`, { timeoutMs: 8000 }); lines.push(`${ip} — ${g.country || '?'}${g.city ? `/${g.city}` : ''} (${g.org || ''})`) } catch { lines.push(`${ip} — تعذّر تحديد الدولة`) } } return lines.join('\n') } },
        { label: 'أولوية عالية لعملية…', icon: 'Gauge', run: () => { const name = promptFor('اسم العملية (مثال: chrome)'); if (!name) throw new Error('أُلغي'); return execOut(`Get-Process -Name '${name.replace(/'/g, "''")}' -ErrorAction Stop | ForEach-Object { $_.PriorityClass = 'High' }; 'priority set'`) } },
        { label: 'إيقاف خدمة ويندوز…', icon: 'Ban', run: () => { const name = promptFor('اسم الخدمة (مثال: Spooler أو WSearch)'); if (!name) throw new Error('أُلغي'); if (!confirmFor(`إيقاف خدمة «${name}» الآن؟ قد تتأثر برامج تستخدمها.`)) throw new Error('أُلغي من المستخدم'); return execOut(`Stop-Service -Name '${name.replace(/'/g, "''")}' -Force -ErrorAction Stop; "stopped"`) } },
        { label: 'إنهاء عملية بالاسم…', icon: 'X', run: () => { const name = promptFor('اسم العملية (مثال: notepad)'); if (!name) throw new Error('أُلغي'); if (!confirmFor(`إنهاء كل عمليات «${name}»؟`)) throw new Error('أُلغي من المستخدم'); return execOut(`Stop-Process -Name '${name.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue; "done"`) } },
        { label: 'إنهاء عملية برقمها…', icon: 'X', run: () => { const pid = promptFor('رقم العملية PID'); if (!pid) throw new Error('أُلغي'); if (!confirmFor(`إنهاء العملية ${pid}؟`)) throw new Error('أُلغي من المستخدم'); return doOut({ op: 'proc.kill', pid: Number(pid) }) } },
        { label: 'عناوين IP المحلية', icon: 'Globe', run: () => execOut('Get-NetIPAddress -AddressFamily IPv4 | Where-Object IPAddress -notlike "169.*" | ForEach-Object { "$($_.InterfaceAlias): $($_.IPAddress)" }') },
        { label: 'اختبار الاتصال', icon: 'Zap', run: () => execOut('(Test-Connection 1.1.1.1 -Count 2 -ErrorAction SilentlyContinue | ForEach-Object { "reply bytes=$($_.ResponseTime)ms" }) -join "`n"') },
      ],
    },
    {
      title: 'أدوات', icon: 'Wrench',
      actions: [
        { label: 'قراءة الحافظة', icon: 'ClipboardList', run: () => doOut({ op: 'clip.get' }) },
        { label: 'نسخ نص للحافظة…', icon: 'Copy', run: async () => { const text = promptFor('النص المراد نسخه إلى حافظة الكمبيوتر'); if (text == null) throw new Error('أُلغي'); await pcDo({ op: 'clip.set', text }); pushClipHistory(text); return 'نُسخ إلى الحافظة وحُفظ في السجل' } },
        { label: 'تفريغ الحافظة', icon: 'Trash2', run: async () => { await pcDo({ op: 'clip.set', text: '' }); return 'فُرّغت الحافظة' } },
        { label: 'إشعار منبثق…', icon: 'Megaphone', run: () => { const text = promptFor('نص الإشعار على شاشة الكمبيوتر', 'رسالة من AIOS'); if (!text) throw new Error('أُلغي'); return execOut(`Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.BalloonTipTitle = 'AIOS'; $n.BalloonTipText = '${text.replace(/'/g, "''")}'; $n.Visible = $true; $n.ShowBalloonTip(6000); Start-Sleep -Seconds 7; $n.Dispose(); "shown"`) } },
        { label: 'فتح موقع/رابط…', icon: 'Globe', run: () => { const url = promptFor('الرابط (https://…)', 'https://example.com'); if (!url) throw new Error('أُلغي'); return doOut({ op: 'app.launch', name: url }) } },
      ],
    },
  ]

  return (
    <main className="h-full min-h-0 overflow-y-auto scroll-thin" aria-label="مساعد الكمبيوتر عبر المحادثة">
      <div className="mx-auto w-full max-w-6xl px-2 pb-5 pt-3 sm:px-5 sm:pt-5">
        {showSetup && (
          <div className="relative mb-3">
            <button
              type="button"
              onClick={() => setShowSetup(false)}
              aria-label="إغلاق إعداد الاتصال"
              className="absolute end-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.08] bg-slate-100 text-slate-500 hover:bg-black/[0.05] hover:text-slate-900"
            >
              <span aria-hidden="true">×</span>
            </button>
            <QuickConnect
              conversationOnly
              onDone={() => { setShowSetup(false); checkConnection() }}
            />
          </div>
        )}
        <ControlDeck
          online={online}
          info={info}
          onConnect={() => setShowSetup(true)}
        />

        <PcBoosters />

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="إجراءات سريعة على الكمبيوتر">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900"><Icon name="Zap" size={15} className="text-amber-700" /> إجراءات سريعة على كمبيوترك</h2>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${online ? 'bg-emerald-400/15 text-emerald-700' : 'bg-rose-500/15 text-rose-600'}`}>{online ? 'الجسر متصل' : 'الجسر غير متصل — شغّل bridge-v10.cjs'}</span>
            <button type="button" onClick={checkConnection} disabled={checking} className="ms-auto inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-800">
              <Icon name="RefreshCw" size={11} className={checking ? 'animate-spin' : ''} /> إعادة فحص الاتصال
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">خمسون إجراءً جاهزًا تعمل عبر جسر التحكم المحلي على جهازك — العمليات الخطرة (إيقاف/إنهاء/تنظيف) تطلب تأكيدك أولًا، وكل مخرجات الأوامر تظهر في صندوق النتائج بالأسفل.</p>
          <div className="mt-3 space-y-4">
            {GROUPS.map((group) => (
              <div key={group.title}>
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold text-slate-700"><Icon name={group.icon} size={12} className="text-emerald-700" /> {group.title}</p>
                <div className="flex flex-wrap gap-1.5">
                  {group.actions.map((a) => (
                    <button
                      key={a.label}
                      type="button"
                      disabled={!!busyAction}
                      onClick={() => runAction(a.label, a.run)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 transition hover:border-emerald-300/30 hover:text-slate-900 disabled:opacity-40"
                    >
                      <Icon name={a.icon} size={11} className={busyAction === a.label ? 'animate-spin' : ''} /> {a.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {!!actionLog && (
            <div className="mt-3 rounded-xl border border-black/[0.08] bg-slate-100 p-3">
              <p className="mb-1 text-[10px] font-bold text-slate-500">نتيجة آخر إجراء</p>
              <pre dir="auto" className="max-h-56 overflow-y-auto scroll-thin whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-800">{actionLog}</pre>
            </div>
          )}
        </section>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="أدوات كمبيوتر إضافية">
          <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900"><Icon name="Wrench" size={15} className="text-emerald-700" /> أدوات إضافية</h2>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">أوضاع جاهزة:</span>
            <button type="button" disabled={!!busyAction} onClick={() => runAction('وضع العمل', async () => { const lines = []; lines.push(await execOut('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name AppsUseLightTheme -Value 0; "dark mode"')); lines.push(await doOut({ op: 'sys.volume', level: 35 })); lines.push(await doOut({ op: 'app.launch', name: 'notepad.exe' })); return lines.join('\n') })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22] disabled:opacity-40"><Icon name="Briefcase" size={11} /> وضع العمل</button>
            <button type="button" disabled={!!busyAction} onClick={() => runAction('وضع اللعب', async () => { const lines = []; lines.push(await doOut({ op: 'sys.volume', level: 80 })); lines.push(await doOut({ op: 'app.launch', name: 'mspaint.exe' })); return lines.join('\n') })} className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-1.5 text-[11px] font-bold text-slate-900 disabled:opacity-40"><Icon name="Puzzle" size={11} /> وضع اللعب</button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">ترتيب النوافذ:</span>
            <button type="button" disabled={!!busyAction} onClick={() => runAction('نصف يسار', () => doOut({ op: 'key.press', keys: 'win+left' }))} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 disabled:opacity-40">نصف يسار</button>
            <button type="button" disabled={!!busyAction} onClick={() => runAction('نصف يمين', () => doOut({ op: 'key.press', keys: 'win+right' }))} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 disabled:opacity-40">نصف يمين</button>
            <button type="button" disabled={!!busyAction} onClick={() => runAction('تكبير النافذة', () => doOut({ op: 'key.press', keys: 'win+up' }))} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 disabled:opacity-40">تكبير</button>
            <button type="button" disabled={!!busyAction} onClick={() => runAction('سطح المكتب', () => doOut({ op: 'key.press', keys: 'win+d' }))} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 disabled:opacity-40">سطح المكتب</button>
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-1.5">
            <div>
              <label htmlFor="edu-sched-time" className="mb-1 block text-[10.5px] font-bold text-slate-500">وقت المهمة المجدولة</label>
              <input id="edu-sched-time" type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[12px] text-slate-900 outline-none" dir="ltr" />
            </div>
            <div>
              <label htmlFor="edu-sched-action" className="mb-1 block text-[10.5px] font-bold text-slate-500">المهمة</label>
              <select id="edu-sched-action" value={schedAction} onChange={(e) => setSchedAction(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[12px] text-slate-900 outline-none">
                <option value="lock">قفل الشاشة</option>
                <option value="sleep">سكون</option>
                <option value="notepad">فتح المفكرة</option>
              </select>
            </div>
            <button
              type="button"
              disabled={!!busyAction}
              onClick={() => runAction('جدولة مهمة', async () => {
                const tr = schedAction === 'lock' ? 'rundll32.exe user32.dll,LockWorkStation' : schedAction === 'sleep' ? 'rundll32.exe powrprof.dll,SetSuspendState 0,1,0' : 'notepad.exe'
                return execOut(`schtasks /create /tn AIOS-Task /tr '${tr}' /st ${schedTime} /f`)
              })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-2 text-[11px] font-bold text-slate-900 disabled:opacity-40"
            >
              <Icon name="Clock" size={11} /> جدولة المهمة
            </button>
            <button
              type="button"
              disabled={!!busyAction}
              onClick={() => runAction('Wake-on-LAN', async () => {
                const macRaw = promptFor('عنوان MAC للجهاز المراد تشغيله (مثال: 00:11:22:33:44:55)', '00:11:22:33:44:55')
                if (!macRaw) throw new Error('أُلغي')
                const mac = macRaw.replace(/[^0-9A-Fa-f]/g, '')
                if (mac.length !== 12) throw new Error('عنوان MAC غير صالح — يجب أن يكون 12 حرفًا ست عشريًا')
                return execOut(`$m='${mac}'; $bytes = 0..5 | ForEach-Object { [byte]::Parse($m.Substring($_*2,2), [Globalization.NumberStyles]::HexNumber) }; $packet = [byte[]]([byte[]](0xFF,0xFF,0xFF,0xFF,0xFF,0xFF) + ($bytes * 16)); $udp = New-Object System.Net.Sockets.UdpClient; $udp.EnableBroadcast = $true; $udp.Send($packet, $packet.Length, '255.255.255.255', 9) | Out-Null; 'magic packet sent'`)
              })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-2 text-[11px] font-bold text-slate-900 disabled:opacity-40"
            >
              <Icon name="Zap" size={11} /> تشغيل جهاز بالشبكة (WoL)
            </button>
            <button
              type="button"
              disabled={!!busyAction}
              onClick={async () => {
                const src = promptFor('مجلد المصدر للنسخ الاحتياطي', 'C:\\Users\\000\\Documents')
                if (!src) return
                const dest = promptFor('مجلد الوجهة للنسخة الاحتياطية', 'D:\\AIOS-Backup\\Documents')
                if (!dest) return
                await runAction('نسخ احتياطي', async () => execOut(`robocopy "${src.replace(/"/g, '')}" "${dest.replace(/"/g, '')}" /E /R:1 /W:1 | Select-Object -Last 12`))
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-2 text-[11px] font-bold text-slate-900 disabled:opacity-40"
            >
              <Icon name="Save" size={11} /> نسخ احتياطي لمجلد
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-slate-500">المهام المجدولة تُنشأ في برنامج Windows (schtasks) باسم AIOS-Task وتعمل حتى دون فتح المنصة في ذلك الوقت.</p>

          {!!clipHistory.length && (
            <div className="mt-3">
              <div className="flex items-center gap-2">
                <p className="text-[11px] font-extrabold text-slate-800">سجل الحافظة</p>
                <button type="button" onClick={() => { setClipHistory([]); try { localStorage.removeItem('aios_clip_history') } catch { /* ignore */ } }} className="ms-auto text-[10px] font-bold text-rose-600 underline underline-offset-2">مسح السجل</button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {clipHistory.map((text, i) => (
                  <button key={`${text}-${i}`} type="button" title={text} onClick={() => runAction('استعادة من سجل الحافظة', async () => { await pcDo({ op: 'clip.set', text }); return 'نُسخ إلى الحافظة' })} className="max-w-[220px] truncate rounded-full border border-black/[0.08] bg-black/[0.05] px-2.5 py-1 text-[10.5px] font-semibold text-slate-800 hover:border-emerald-300/30">
                    {text.slice(0, 40)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="ملاءمة النماذج المحلية لقدرات الجهاز">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900"><Icon name="Gauge" size={15} className="text-emerald-700" /> النماذج المحلية على قدّ جهازك</h2>
            <button
              type="button"
              disabled={!online || !!busyAction}
              onClick={() => runAction('مهمة ملاءمة الجهاز المعقدة', runDeviceFitTask)}
              className="ms-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-2 text-[11.5px] font-extrabold text-[#052e22] disabled:opacity-40"
            >
              <Icon name={busyAction === 'مهمة ملاءمة الجهاز المعقدة' ? 'Loader2' : 'Cpu'} size={12} className={busyAction === 'مهمة ملاءمة الجهاز المعقدة' ? 'animate-spin' : ''} />
              {busyAction === 'مهمة ملاءمة الجهاز المعقدة' ? 'جارٍ تنفيذ المهمة المعقدة…' : 'شغّل المهمة المعقدة'}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
            سلسلة كاملة عبر الجسر: قياس المعالج والرام وكرت الشاشة الحقيقي، ثم تقييم كل نموذج مثبت،
            ثم تطبيق الأنسب لجهازك بسياق آمن، ثم توليد تجريبي وقياس بصمته الفعلية، وأخيرًا تحريره من الذاكرة —
            حتى لا يعلّق الحاسوب. النتائج تظهر في سجل الإجراءات أدناه.
          </p>
        </section>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="التحكم المرئي بالشاشة والفأرة">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900"><Icon name="MousePointerClick" size={15} className="text-emerald-700" /> التحكم المرئي بالشاشة والفأرة</h2>
            <span className="ms-auto flex flex-wrap gap-1.5">
              <button type="button" disabled={!online || busyAction} onClick={() => runAction('لقطة شاشة', captureView)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22] disabled:opacity-40"><Icon name="Camera" size={11} /> التقط الشاشة</button>
              <button type="button" disabled={!online || busyAction} onClick={() => runAction('لقطات متسلسلة', burstCapture)} className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-1.5 text-[11px] font-bold text-slate-900 disabled:opacity-40"><Icon name="Images" size={11} /> لقطات متسلسلة ×5</button>
              <button type="button" disabled={!online} onClick={() => setLiveView((v) => !v)} aria-pressed={liveView} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold disabled:opacity-40 ${liveView ? 'bg-rose-400 text-[#4c0519]' : 'border border-black/[0.08] bg-black/[0.05] text-slate-900'}`}>
                <Icon name={liveView ? 'Square' : 'Video'} size={11} /> {liveView ? 'إيقاف البث المباشر' : 'عرض مباشر للشاشة'}
              </button>
              <button
                type="button"
                disabled={!online}
                aria-pressed={bigCursor}
                onClick={async () => {
                  try {
                    if (bigCursor) {
                      await pcDo({ op: 'cursor.overlay', action: 'stop' })
                      setBigCursor(false)
                      pushToast('أُوقف أثر المؤشر — المؤشر الأصلي كما هو', 'ok')
                    } else {
                      const r = await pcDo({ op: 'cursor.overlay', action: 'start' })
                      setBigCursor(Boolean(r?.started || r?.already))
                      pushToast('أثر المؤشر يعمل — المؤشر الأصلي يتحرك بشكله الطبيعي مع أثر خفيف يوضح المسار', 'ok')
                    }
                  } catch (e) { pushToast(e?.message || 'تعذّر التحكم بالمؤشر الكبير', 'warn') }
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold disabled:opacity-40 ${bigCursor ? 'bg-rose-400 text-[#4c0519]' : 'border border-rose-300/40 bg-rose-500/10 text-rose-600'}`}
              >
                <Icon name="MousePointer2" size={11} /> {bigCursor ? 'إيقاف أثر المؤشر' : 'أثر المؤشر ونبض النقر'}
              </button>
              <button
                type="button"
                disabled={!online}
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('aios-run-task', { detail: 'مهمة عملاقة معقدة جدا جدا وطويلة بالفأرة والرؤية' }))
                  document.querySelector('#pc-assistant-prompt')?.scrollIntoView({ block: 'center' })
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-400 px-3 py-1.5 text-[11px] font-extrabold text-[#4c0519] disabled:opacity-40"
              >
                <Icon name="Rocket" size={11} /> شغّل المهمة العملاقة
              </button>
              <button
                type="button"
                disabled={!online}
                aria-pressed={autoShot}
                onClick={() => { setAutoShot((v) => !v); pushToast(autoShot ? 'أُوقفت إعادة الالتقاط التلقائي بعد النقرات' : 'ستُعاد اللقطة تلقائيًا بعد كل نقرة على الصورة', 'ok') }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold disabled:opacity-40 ${autoShot ? 'bg-sky-400 text-[#082f49]' : 'border border-black/[0.08] bg-black/[0.05] text-slate-900'}`}
              >
                <Icon name="Camera" size={11} /> إعادة التقاط بعد النقر
              </button>
              <button
                type="button"
                disabled={!online}
                onClick={async () => {
                  try {
                    const r = await pcDo({ op: 'screen.info' })
                    const s = r?.screen
                    if (s?.width && s?.cursor) {
                      setCursorMark({ x: (s.cursor.x / s.width) * 100, y: (s.cursor.y / s.height) * 100 })
                      pushToast(`المؤشر الحقيقي عند (${s.cursor.x}, ${s.cursor.y}) — الدائرة على اللقطة`, 'ok')
                    }
                  } catch (e) { pushToast(e?.message || 'تعذّر قراءة موضع المؤشر', 'warn') }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-1.5 text-[11px] font-bold text-slate-900 disabled:opacity-40"
              >
                <Icon name="LocateFixed" size={11} /> أظهر موضع المؤشر الحقيقي
              </button>
              <button
                type="button"
                disabled={!online}
                onClick={() => runAction('قراءة نص الشاشة', async () => { const r = await pcDo({ op: 'screen.text' }); return String(r?.text || '').slice(0, 2500) || 'لا نص مقروء في النافذة الأمامية' })}
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-1.5 text-[11px] font-bold text-slate-900 disabled:opacity-40"
              >
                <Icon name="FileText" size={11} /> اقرأ نص الشاشة
              </button>
              <button
                type="button"
                onClick={async () => {
                  try { window.dispatchEvent(new Event('aios-stop-all')) } catch { /* ignore */ }
                  setLiveView(false)
                  setBigCursor(false)
                  try { await pcDo({ op: 'cursor.overlay', action: 'stop' }) } catch { /* تجاهل */ }
                  pushToast('أُوقف كل شيء فورًا (بث/مؤشر/خطة جارية)', 'warn')
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3 py-1.5 text-[11px] font-extrabold text-slate-900 hover:bg-rose-400"
              >
                <Icon name="OctagonX" size={11} /> إيقاف طارئ
              </button>
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">مهام جاهزة:</span>
            {[['بداية اليوم', 'Sunrise'], ['وضع اجتماع', 'Presentation'], ['وضع التركيز', 'Focus'], ['وضع اللعب', 'Gamepad2'], ['إغلاق اليوم', 'MoonStar']].map(([label, icon]) => (
              <button key={label} type="button" disabled={!online} onClick={() => window.dispatchEvent(new CustomEvent('aios-run-task', { detail: label }))} className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.05] px-2.5 py-1 text-[10.5px] font-bold text-slate-900 disabled:opacity-40"><Icon name={icon} size={11} /> {label}</button>
            ))}
            <span className="ms-auto flex items-center gap-1" role="group" aria-label="سرعة انزلاق المؤشر">
              <span className="text-[9.5px] text-slate-500">سرعة المؤشر:</span>
              {[[1100, 'بطيء'], [650, 'عادي'], [300, 'سريع']].map(([ms, label]) => (
                <button key={ms} type="button" aria-pressed={glideSpeed === ms} onClick={() => { setGlideSpeed(ms); try { localStorage.setItem('aios_glide_ms', String(ms)) } catch { /* ignore */ } }} className={`rounded-md px-2 py-1 text-[10px] font-bold ${glideSpeed === ms ? 'bg-emerald-400 text-[#052e22]' : 'border border-black/10 text-slate-700'}`}>{label}</button>
              ))}
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="نمط النقر على الصورة">
            <span className="text-[11px] font-bold text-slate-500">عند النقر على الصورة:</span>
            {[['single', 'نقر أيسر'], ['double', 'نقر مزدوج'], ['right', 'نقر أيمن'], ['drag', 'سحب بين نقطتين'], ['scroll', 'تمرير عند النقطة'], ['crop', 'قص منطقة']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => { setClickMode(id); setDragStart(null) }} aria-pressed={clickMode === id} className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${clickMode === id ? 'bg-emerald-400 text-[#052e22]' : 'border border-black/[0.08] bg-black/[0.05] text-slate-800'}`}>{label}</button>
            ))}
            <span className="flex items-center gap-1" role="group" aria-label="تكبير اللقطة">
              {[1, 1.5, 2].map((z) => (
                <button key={z} type="button" onClick={() => setShotZoom(z)} aria-pressed={shotZoom === z} className={`rounded-md px-2 py-1 text-[10px] font-bold ${shotZoom === z ? 'bg-sky-400 text-[#082f49]' : 'border border-black/10 text-slate-700'}`} dir="ltr">{z}×</button>
              ))}
            </span>
            <span className="text-[10px] text-slate-500">
              {screenSize ? `دقة الشاشة ${screenSize.w}×${screenSize.h}` : 'ستُقرأ الدقة مع أول لقطة'}
              {hoverPoint ? ` · المؤشر فوق اللقطة: ${hoverPoint.x}, ${hoverPoint.y}` : ''}
              {dragStart ? ` · بداية السحب: ${dragStart.x}, ${dragStart.y} — انقر النهاية` : ''}
              {liveView ? ' · بث مباشر كل ثانيتين' : ''}
            </span>
          </div>

          {viewShot ? (
            <div className="mt-2.5">
              <div className="relative max-w-3xl overflow-auto scroll-thin rounded-xl border border-black/10">
                <img
                  src={viewShot}
                  alt="لقطة شاشة حية من جهازك — انقر أي نقطة للتنفيذ عليها"
                  className="block cursor-crosshair"
                  style={{ width: `${shotZoom * 100}%`, maxWidth: 'none' }}
                  onClick={onShotClick}
                  onMouseMove={(e) => setHoverPoint(pointFromEvent(e))}
                  onMouseLeave={() => setHoverPoint(null)}
                />
                {cursorMark && (
                  <span className="pointer-events-none absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-rose-400 bg-rose-500/40 text-[10px] font-black text-slate-900" style={{ left: `${cursorMark.x}%`, top: `${cursorMark.y}%` }} aria-hidden="true">⌖</span>
                )}
                {cropStart && (
                  <span className="pointer-events-none absolute z-10 rounded-full bg-emerald-400 px-2 py-0.5 text-[9px] font-black text-[#052e22]" style={{ left: `${(cropStart.x / (screenSize?.w || 1920)) * 100}%`, top: `${(cropStart.y / (screenSize?.h || 1080)) * 100}%` }}>ركن القص الأول</span>
                )}
              </div>
              {!!shotGallery.length && (
                <div className="mt-2 flex flex-wrap gap-1.5" aria-label="معرض اللقطات المتسلسلة">
                  {shotGallery.map((s, i) => (
                    <button key={i} type="button" onClick={() => setViewShot(s)} className="rounded-lg overflow-hidden border border-black/10 hover:border-emerald-300/50" aria-label={`عرض اللقطة ${i + 1}`}>
                      <img src={s} alt="" className="h-14 w-24 object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-2.5 flex min-h-[140px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-black/[0.08] p-4 text-center">
              <Icon name="Monitor" size={20} className="text-slate-600" />
              <p className="text-[11px] text-slate-500">{online ? 'اضغط «التقط الشاشة» ثم انقر أي نقطة في الصورة لتنفيذ النقر عليها مباشرة' : 'شغّل الجسر أولاً لتفعيل التحكم المرئي'}</p>
            </div>
          )}

          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-black/[0.08] bg-slate-100 p-3">
              <p className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-slate-900"><Icon name="AppWindow" size={12} className="text-emerald-700" /> النوافذ المفتوحة</p>
              <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('قائمة النوافذ', loadWindows)} className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-900 disabled:opacity-40"><Icon name="RefreshCw" size={10} /> تحديث قائمة النوافذ</button>
              {!!winList.length && (
                <ul className="mt-2 space-y-1 max-h-44 overflow-y-auto scroll-thin">
                  {winList.map((w, i) => (
                    <li key={`${w.pid}-${i}`} className="flex items-center gap-1.5 rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5">
                      <Icon name="AppWindow" size={11} className="shrink-0 text-slate-500" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold text-slate-900">{w.title || w.app}</span>
                        <span className="block text-[9px] text-slate-500">{w.app} · pid {w.pid}</span>
                      </span>
                      <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('تركيز نافذة', async () => { await pcDo({ op: 'window.focus', title: w.title || w.app }); return `رُكّزت نافذة «${w.title || w.app}»` })} className="rounded-md bg-emerald-400/15 px-2 py-1 text-[10px] font-bold text-emerald-700 disabled:opacity-40">تركيز</button>
                      <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('تصغير نافذة', async () => { await pcDo({ op: 'window.state', title: w.title || w.app, action: 'minimize' }); return `صُغّرت «${w.title || w.app}»` })} className="rounded-md bg-sky-400/15 px-2 py-1 text-[10px] font-bold text-sky-700 disabled:opacity-40">تصغير</button>
                      <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('تكبير نافذة', async () => { await pcDo({ op: 'window.state', title: w.title || w.app, action: 'maximize' }); return `كُبّرت «${w.title || w.app}»` })} className="rounded-md bg-violet-400/15 px-2 py-1 text-[10px] font-bold text-violet-100 disabled:opacity-40">تكبير</button>
                      <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('تثبيت نافذة بالمقدمة', async () => { await pcDo({ op: 'window.topmost', title: w.title || w.app, on: true }); return `ثُبّتت «${w.title || w.app}» دائمًا في المقدمة` })} className="rounded-md bg-amber-400/15 px-2 py-1 text-[10px] font-bold text-amber-700 disabled:opacity-40">تثبيت↑</button>
                      <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('إغلاق نافذة', async () => { if (!confirmFor(`إغلاق نافذة «${w.title || w.app}»؟ قد يفقد البرنامج عملًا غير محفوظ.`)) throw new Error('أُلغي من المستخدم'); await pcDo({ op: 'window.close', title: w.title || w.app }); return `أُغلقت نافذة «${w.title || w.app}»` })} className="rounded-md bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-600 disabled:opacity-40">إغلاق</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-black/[0.08] bg-slate-100 p-3">
              <p className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-slate-900"><Icon name="Mouse" size={12} className="text-emerald-700" /> فأرة وكتابة دقيقة</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <input type="number" value={mouseXY.x} onChange={(e) => setMouseXY((v) => ({ ...v, x: e.target.value }))} placeholder="X" aria-label="إحداثي X" dir="ltr" className="field w-20 rounded-lg px-2 py-1.5 text-[11px] text-slate-900 outline-none" />
                <input type="number" value={mouseXY.y} onChange={(e) => setMouseXY((v) => ({ ...v, y: e.target.value }))} placeholder="Y" aria-label="إحداثي Y" dir="ltr" className="field w-20 rounded-lg px-2 py-1.5 text-[11px] text-slate-900 outline-none" />
                <button type="button" disabled={!online || !!busyAction || mouseXY.x === '' || mouseXY.y === ''} onClick={() => runAction('تحريك المؤشر', async () => { await pcDo({ op: 'mouse.move', x: Number(mouseXY.x), y: Number(mouseXY.y) }); return `حُرّك المؤشر إلى (${mouseXY.x}, ${mouseXY.y})` })} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-900 disabled:opacity-40">تحريك</button>
                <button type="button" disabled={!online || !!busyAction || mouseXY.x === '' || mouseXY.y === ''} onClick={() => runAction('نقر عند الإحداثيات', async () => { await glideTo(Number(mouseXY.x), Number(mouseXY.y), 800); await pcDo({ op: 'mouse.click' }); return `انزلق المؤشر ثم نُقر عند (${mouseXY.x}, ${mouseXY.y})` })} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-900 disabled:opacity-40">انزلق وانقر هنا</button>
                <button type="button" disabled={!online || !!busyAction || mouseXY.x === '' || mouseXY.y === ''} onClick={() => runAction('ضغط مطوّل بالمؤشر', async () => { await pcDo({ op: 'mouse.hold', x: Number(mouseXY.x), y: Number(mouseXY.y), ms: 1500 }); return `ضُغط مطولًا عند (${mouseXY.x}, ${mouseXY.y}) لمدة 1.5 ثانية` })} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-900 disabled:opacity-40">ضغط مطوّل</button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <input value={typeText} onChange={(e) => setTypeText(e.target.value)} placeholder="نص يُكتب في النافذة المركّزة الآن…" aria-label="نص الكتابة عند المؤشر" className="field min-w-[160px] flex-1 rounded-lg px-2 py-1.5 text-[11px] text-slate-900 outline-none" />
                <button type="button" disabled={!online || !!busyAction || !typeText.trim()} onClick={() => runAction('كتابة عند المؤشر', async () => { const r = await pcDo({ op: 'key.type', text: typeText }); return `كُتب ${r.typed || typeText.length} حرفًا (عبر الحافظة ثم لصق Ctrl+V — ستتغير محتويات حافظتك)` })} className="rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[10.5px] font-extrabold text-[#052e22] disabled:opacity-40">اكتب الآن</button>
                <button type="button" disabled={!online || !!busyAction || !typeText.trim()} onClick={() => runAction('كتابة بطيئة مرئية', async () => { const chars = [...typeText]; let done = 0; for (let i = 0; i < chars.length; i += 3) { await pcDo({ op: 'key.type', text: chars.slice(i, i + 3).join('') }); done += 3; await new Promise((res) => setTimeout(res, 140)) } return `كُتب ${chars.length} حرفًا ببطء مرئي على دفعات` })} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-900 disabled:opacity-40">اكتب ببطء (مرئي)</button>
              </div>
              <p className="mt-1 text-[9.5px] text-slate-500">الكتابة تتم بلصق النص عبر الحافظة (Ctrl+V) في النافذة المركّزة حاليًا — ركّز الحقل أولًا بالنقر على الصورة.</p>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-black/[0.08] bg-slate-100 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-slate-900"><Icon name="Accessibility" size={12} className="text-emerald-700" /> عناصر النافذة الأمامية (UI Automation)</p>
              <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('قراءة عناصر النافذة', loadA11y)} className="ms-auto inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-900 disabled:opacity-40"><Icon name="ScanSearch" size={10} /> اقرأ عناصر النافذة الأمامية</button>
            </div>
            {a11y ? (
              <div className="mt-2">
                <p className="text-[10px] text-slate-500">النافذة: <b className="text-slate-800">{a11y.windowName || '—'}</b> · عناصر قابلة للضغط: {a11y.flat.length} (تُقرأ أسماء العناصر فقط — لا تُقرأ كلمات المرور أو قيم الحقول)</p>
                <ul className="mt-1.5 space-y-1 max-h-48 overflow-y-auto scroll-thin">
                  {a11y.flat.slice(0, 40).map((n) => (
                    <li key={n.id} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5">
                      <Icon name="MousePointerClick" size={10} className="shrink-0 text-slate-500" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold text-slate-900">{n.name || n.automationId || n.controlType}</span>
                        <span className="block text-[9px] text-slate-500">{String(n.controlType || '').replace('ControlType.', '')}{n.bounds?.width ? ` · ${n.bounds.width}×${n.bounds.height} عند (${n.bounds.x}, ${n.bounds.y})` : ''}</span>
                      </span>
                      {(n.actions || []).filter((a) => a !== 'setValue').map((a) => (
                        <button key={a} type="button" disabled={!online || !!busyAction} onClick={() => invokeA11y(n, a)} className="rounded-md bg-emerald-400/15 px-2 py-1 text-[10px] font-bold text-emerald-700 disabled:opacity-40">{A11Y_ACTION_LABELS[a] || a}</button>
                      ))}
                      {(n.actions || []).includes('setValue') && (
                        <button type="button" disabled={!online || !!busyAction} onClick={() => invokeA11y(n, 'setValue')} className="rounded-md bg-sky-400/15 px-2 py-1 text-[10px] font-bold text-sky-700 disabled:opacity-40">ضع قيمة</button>
                      )}
                    </li>
                  ))}
                </ul>
                {a11y.flat.length > 40 && <p className="mt-1 text-[9.5px] text-slate-500">…و{String(a11y.flat.length - 40)} عناصر أخرى — ركّز نافذة أصغر ثم أعد القراءة.</p>}
              </div>
            ) : (
              <p className="mt-1.5 text-[10.5px] text-slate-500">ركّز أي نافذة (مثل المفكرة أو المتصفح) ثم اضغط القراءة: تظهر أزرارها وخياراتها الحقيقية القابلة للضغط بالاسم مباشرة.</p>
            )}
          </div>
        </section>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="مشغل التطبيقات والملفات الحديثة">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-slate-900"><Icon name="LayoutGrid" size={14} className="text-emerald-700" /> مشغّل التطبيقات</h2>
            <span className="ms-auto flex flex-wrap items-center gap-1.5">
              <input value={appQuery} onChange={(e) => setAppQuery(e.target.value)} placeholder="ابحث تطبيقًا…" aria-label="بحث في التطبيقات المثبتة" className="field w-44 rounded-lg px-2 py-1.5 text-[11px] text-slate-900 outline-none" />
              <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('قراءة التطبيقات', async () => { const r = await pcDo({ op: 'app.list' }); setAppList(r?.apps || []); setRecentList(r?.recent || []); return `وُجد ${(r?.apps || []).length} تطبيقًا و${(r?.recent || []).length} ملفًا حديثًا` })} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22] disabled:opacity-40"><Icon name="RefreshCw" size={11} /> تحميل القائمة</button>
            </span>
          </div>
          {!!recentList.length && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold text-slate-500">حديثًا:</span>
              {recentList.slice(0, 10).map((name) => (
                <button key={name} type="button" disabled={!online || !!busyAction} onClick={() => runAction('فتح ملف حديث', async () => { const p = await execOut(`Join-Path $env:APPDATA 'Microsoft\\Windows\\Recent\\${name.replace(/'/g, "''")}.lnk'`); const path = String(p).trim().split(/\r?\n/).pop(); await pcDo({ op: 'app.launch', name: path }); return `فُتح: ${name}` })} className="max-w-[180px] truncate rounded-full border border-black/[0.08] bg-black/[0.05] px-2.5 py-1 text-[10px] font-semibold text-slate-800 hover:border-emerald-300/40" title={name}>{name}</button>
              ))}
            </div>
          )}
          {!!appList.length && (
            <ul className="mt-2 space-y-1 max-h-52 overflow-y-auto scroll-thin">
              {appList.filter((a) => !appQuery.trim() || String(a.name || '').toLowerCase().includes(appQuery.trim().toLowerCase())).slice(0, 30).map((a) => (
                <li key={a.appId + a.name} className="flex items-center gap-1.5 rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5">
                  <Icon name="AppWindow" size={11} className="shrink-0 text-slate-500" />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-900">{a.name}</span>
                  <button type="button" disabled={!online || !!busyAction} onClick={() => runAction('تشغيل تطبيق', async () => { await pcDo({ op: 'app.launch', name: `shell:AppsFolder\\${a.appId}` }); return `شُغّل: ${a.name}` })} className="rounded-md bg-emerald-400/15 px-2 py-1 text-[10px] font-bold text-emerald-700 disabled:opacity-40">تشغيل</button>
                </li>
              ))}
            </ul>
          )}
          {!appList.length && <p className="mt-2 text-[10.5px] text-slate-500">اضغط «تحميل القائمة» لعرض كل تطبيقات Windows القابلة للبحث والتشغيل من هنا.</p>}
        </section>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="مكتبة الماكرو المسجلة">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-slate-900"><Icon name="Repeat" size={14} className="text-emerald-700" /> مكتبة الماكرو</h2>
            <span className="text-[10px] text-slate-500">تُسجّل خطط المحادثة المنجزة تلقائيًا — شغّلها في أي وقت بضغطة</span>
          </div>
          {macros.length ? (
            <ul className="mt-2 space-y-1.5">
              {macros.map((m) => (
                <li key={m.id} className="flex items-center gap-1.5 rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5">
                  <Icon name="Zap" size={11} className="shrink-0 text-amber-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-semibold text-slate-900">{m.name}</span>
                    <span className="block text-[9px] text-slate-500">{m.ops?.length || 0} خطوة · {m.at ? new Date(m.at).toLocaleDateString('ar-EG-u-nu-latn') : ''}</span>
                  </span>
                  <button type="button" disabled={!online} onClick={() => window.dispatchEvent(new CustomEvent('aios-run-macro', { detail: { id: m.id } }))} className="rounded-md bg-emerald-400 px-2 py-1 text-[10px] font-extrabold text-[#052e22] disabled:opacity-40">تشغيل</button>
                  <button type="button" onClick={() => { const next = macros.filter((x) => x.id !== m.id); setMacros(next); try { localStorage.setItem('aios_deck_macros', JSON.stringify(next)) } catch { /* ignore */ } }} className="rounded-md bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-600">حذف</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[10.5px] text-slate-500">لا ماكرو مسجل بعد — نفّذ أي خطة من محادثة مساعد الكمبيوتر بالأعلى وستظهر هنا جاهزة للإعادة.</p>
          )}
        </section>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-black/[0.05] p-4" aria-label="نموذج توليد الصور المحلي ComfyUI">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900"><Icon name="Image" size={15} className="text-emerald-700" /> نموذج الصور على جهازك (ComfyUI)</h2>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${comfyOnline ? 'bg-emerald-400/15 text-emerald-700' : 'bg-rose-500/15 text-rose-600'}`}>{comfyOnline ? 'متصل ويعمل' : 'غير متصل'}</span>
            <span className="ms-auto flex flex-wrap gap-1.5">
              <button type="button" onClick={() => runAction('تشغيل ComfyUI', launchComfy)} disabled={!!busyAction} className="inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[10.5px] font-extrabold text-[#052e22] disabled:opacity-40"><Icon name="Play" size={11} /> تشغيل</button>
              <button type="button" onClick={() => runAction('إيقاف ComfyUI', stopComfy)} disabled={!!busyAction} className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-600 disabled:opacity-40"><Icon name="Square" size={11} /> إيقاف</button>
              <button type="button" onClick={refreshComfy} className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-800"><Icon name="RefreshCw" size={11} /> فحص جديد</button>
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500" dir="ltr">
            {COMFY_DIR} — model found on this device: {COMFY_MODEL_NOTE}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            يُكتشف النموذج تلقائيًا من خادم ComfyUI عند الاتصال (Checkpoint أو UNET) ويعمل مع أي مزوّد محادثة تختاره. للتشغيل مع CORS للمتصفح: <span dir="ltr" className="font-mono">python main.py --listen 127.0.0.1 --port 8188 --enable-cors-header "*"</span>
          </p>
          {!!comfyModels.length && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {comfyModels.map((m) => <span key={m} dir="ltr" className="rounded-full bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-700">{m}</span>)}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <input
              value={imgPrompt}
              onChange={(e) => setImgPrompt(e.target.value)}
              placeholder="وصف الصورة التجريبية (الإنجليزية أدق غالبًا)…"
              aria-label="وصف الصورة التجريبية"
              className="field min-w-[220px] flex-1 rounded-xl px-3 py-2 text-[12px] text-slate-900 outline-none"
            />
            <button type="button" onClick={generateTestImage} disabled={!!comfyBusy} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-[12px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300 disabled:opacity-40">
              <Icon name={comfyBusy === 'gen' ? 'Loader2' : 'Sparkles'} size={13} className={comfyBusy === 'gen' ? 'animate-spin' : ''} /> ولّد صورة تجريبية
            </button>
          </div>
          {!!imgUrl && (
            <div className="mt-3">
              <img src={imgUrl} alt="صورة مولدة بنموذج جهازك المحلي" className="w-full max-w-xl rounded-xl border border-black/10" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetch(imgUrl)
                    const blob = await res.blob()
                    await saveBlobFile(blob, 'aios-comfy-image.png')
                    pushToast('نُزّلت الصورة', 'ok')
                  } catch { pushToast('تعذّر تنزيل الصورة', 'warn') }
                }}
                className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-1.5 text-[11px] font-semibold text-slate-800"
              >
                <Icon name="Download" size={11} /> تنزيل الصورة
              </button>
            </div>
          )}
        </section>

        <div className="sr-only" aria-live="polite">
          {checking ? 'جارٍ التحقق من اتصال الكمبيوتر' : online ? 'الكمبيوتر متصل' : 'الكمبيوتر غير متصل'}
        </div>
      </div>
    </main>
  )
}
