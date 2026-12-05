import { useCallback, useEffect, useState } from 'react'
import ControlDeck from '../components/ControlDeck'
import QuickConnect from '../components/QuickConnect'
import Icon from '../components/Icon'
import { pcInfo, pcPing, pcDo, pcExec, pcFile, comfyPing, comfyGenerate } from '../engine'
import { useApp } from '../hooks/useAppState'
import { saveBlobFile } from '../fileExport'

const COMFY_DIR = 'C:\\Users\\000\\Documents\\comfy\\ComfyUI'
const COMFY_MODEL_NOTE = 'flux1-schnell-fp8.safetensors'

export default function PcControl() {
  const { pushToast, settings } = useApp()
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
        { label: 'نسخ نص للحافظة…', icon: 'Copy', run: async () => { const text = promptFor('النص المراد نسخه إلى حافظة الكمبيوتر'); if (text == null) throw new Error('أُلغي'); await pcDo({ op: 'clip.set', text }); return 'نُسخ إلى الحافظة' } },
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
              className="absolute end-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-black/20 text-slate-400 hover:bg-white/[0.06] hover:text-white"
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

        <section className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4" aria-label="إجراءات سريعة على الكمبيوتر">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-white"><Icon name="Zap" size={15} className="text-amber-300" /> إجراءات سريعة على كمبيوترك</h2>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${online ? 'bg-emerald-400/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>{online ? 'الجسر متصل' : 'الجسر غير متصل — شغّل bridge-v10.cjs'}</span>
            <button type="button" onClick={checkConnection} disabled={checking} className="ms-auto inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-200">
              <Icon name="RefreshCw" size={11} className={checking ? 'animate-spin' : ''} /> إعادة فحص الاتصال
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">خمسون إجراءً جاهزًا تعمل عبر جسر التحكم المحلي على جهازك — العمليات الخطرة (إيقاف/إنهاء/تنظيف) تطلب تأكيدك أولًا، وكل مخرجات الأوامر تظهر في صندوق النتائج بالأسفل.</p>
          <div className="mt-3 space-y-4">
            {GROUPS.map((group) => (
              <div key={group.title}>
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold text-slate-300"><Icon name={group.icon} size={12} className="text-emerald-300" /> {group.title}</p>
                <div className="flex flex-wrap gap-1.5">
                  {group.actions.map((a) => (
                    <button
                      key={a.label}
                      type="button"
                      disabled={!!busyAction}
                      onClick={() => runAction(a.label, a.run)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-300/30 hover:text-white disabled:opacity-40"
                    >
                      <Icon name={a.icon} size={11} className={busyAction === a.label ? 'animate-spin' : ''} /> {a.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {!!actionLog && (
            <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/30 p-3">
              <p className="mb-1 text-[10px] font-bold text-slate-400">نتيجة آخر إجراء</p>
              <pre dir="auto" className="max-h-56 overflow-y-auto scroll-thin whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-200">{actionLog}</pre>
            </div>
          )}
        </section>

        <section className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4" aria-label="نموذج توليد الصور المحلي ComfyUI">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-white"><Icon name="Image" size={15} className="text-emerald-300" /> نموذج الصور على جهازك (ComfyUI)</h2>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${comfyOnline ? 'bg-emerald-400/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>{comfyOnline ? 'متصل ويعمل' : 'غير متصل'}</span>
            <span className="ms-auto flex flex-wrap gap-1.5">
              <button type="button" onClick={() => runAction('تشغيل ComfyUI', launchComfy)} disabled={!!busyAction} className="inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[10.5px] font-extrabold text-[#052e22] disabled:opacity-40"><Icon name="Play" size={11} /> تشغيل</button>
              <button type="button" onClick={() => runAction('إيقاف ComfyUI', stopComfy)} disabled={!!busyAction} className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-200 disabled:opacity-40"><Icon name="Square" size={11} /> إيقاف</button>
              <button type="button" onClick={refreshComfy} className="inline-flex items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-200"><Icon name="RefreshCw" size={11} /> فحص جديد</button>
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
              {comfyModels.map((m) => <span key={m} dir="ltr" className="rounded-full bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-100">{m}</span>)}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <input
              value={imgPrompt}
              onChange={(e) => setImgPrompt(e.target.value)}
              placeholder="وصف الصورة التجريبية (الإنجليزية أدق غالبًا)…"
              aria-label="وصف الصورة التجريبية"
              className="field min-w-[220px] flex-1 rounded-xl px-3 py-2 text-[12px] text-slate-100 outline-none"
            />
            <button type="button" onClick={generateTestImage} disabled={!!comfyBusy} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-[12px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300 disabled:opacity-40">
              <Icon name={comfyBusy === 'gen' ? 'Loader2' : 'Sparkles'} size={13} className={comfyBusy === 'gen' ? 'animate-spin' : ''} /> ولّد صورة تجريبية
            </button>
          </div>
          {!!imgUrl && (
            <div className="mt-3">
              <img src={imgUrl} alt="صورة مولدة بنموذج جهازك المحلي" className="w-full max-w-xl rounded-xl border border-white/10" />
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
                className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-[11px] font-semibold text-slate-200"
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
