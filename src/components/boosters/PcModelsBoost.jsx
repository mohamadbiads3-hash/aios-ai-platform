import { useMemo, useState } from 'react'
import Icon from '../Icon'
import { useApp } from '../../hooks/useAppState'
import {
  BoosterShell, ToolTabs, StatMini, NumField, CopyRow,
  boostBtn, boostPrimary, boostField, boostLabel, boostOut,
  useStoredState, downloadTextFile, copyText,
} from './BoostShared'
import {
  subnetInfo, convertPath, passwordStrength, fileExtensionRisk, safeFileName,
  modelSizeGB, kvCacheGB, generationSeconds, cloudMonthlyCost, fitAssessment, parseHFModelRef,
} from '../../lib/sectionBoosters'
import { generatePassword } from '../../lib/toolkit'
import { PHONE_MODELS, detectPhoneRuntime, recommendedPhoneModel, getPhoneEngine, clearPhoneModelCache } from '../../lib/phoneModels'

function ErrorText({ err }) {
  if (!err) return null
  return <p role="alert" className="mt-2 rounded-xl border border-rose-400/25 bg-rose-500/[0.09] px-3 py-2 text-[11px] font-bold text-rose-600">{err}</p>
}

/* ================= التحكم بالكمبيوتر: 15 ميزة ================= */

const WIN_SHORTCUTS = [
  { keys: 'Win + D', desc: 'إظهار سطح المكتب' },
  { keys: 'Win + E', desc: 'مستكشف الملفات' },
  { keys: 'Win + I', desc: 'الإعدادات' },
  { keys: 'Win + L', desc: 'قفل الجهاز' },
  { keys: 'Win + R', desc: 'تشغيل أمر سريع' },
  { keys: 'Win + Shift + S', desc: 'لقطة شاشة لمنطقة' },
  { keys: 'Alt + Tab', desc: 'التبديل بين النوافذ' },
  { keys: 'Win + Tab', desc: 'عرض المهام والأسطح الافتراضية' },
  { keys: 'Ctrl + Shift + Esc', desc: 'مدير المهام' },
  { keys: 'Win + X', desc: 'قائمة أدوات النظام' },
  { keys: 'Win + V', desc: 'سجل الحافظة' },
  { keys: 'Win + .', desc: 'لوحة الرموز التعبيرية' },
  { keys: 'Win + Shift + ←/→', desc: 'نقل النافذة بين الشاشات' },
  { keys: 'Ctrl + Win + D', desc: 'سطح مكتب افتراضي جديد' },
  { keys: 'Win + G', desc: 'شريط الألعاب Game Bar' },
  { keys: 'F2', desc: 'إعادة تسمية ملف محدد' },
  { keys: 'Shift + Delete', desc: 'حذف نهائي بلا سلة' },
  { keys: 'Alt + Enter', desc: 'خصائص العنصر المحدد' },
]

const COMMON_PORTS = [
  { port: 21, service: 'FTP', use: 'نقل ملفات قديم' },
  { port: 22, service: 'SSH', use: 'اتصال آمن بجهاز بعيد' },
  { port: 25, service: 'SMTP', use: 'إرسال البريد' },
  { port: 53, service: 'DNS', use: 'تحويل الأسماء إلى عناوين' },
  { port: 80, service: 'HTTP', use: 'مواقع الويب' },
  { port: 443, service: 'HTTPS', use: 'مواقع آمنة' },
  { port: 445, service: 'SMB', use: 'مشاركة ملفات ويندوز المحلية' },
  { port: 3306, service: 'MySQL', use: 'قاعدة بيانات MySQL' },
  { port: 3389, service: 'RDP', use: 'سطح المكتب البعيد' },
  { port: 5432, service: 'PostgreSQL', use: 'قاعدة بيانات PostgreSQL' },
  { port: 5900, service: 'VNC', use: 'تحكم مرئي بعيد' },
  { port: 6379, service: 'Redis', use: 'قاعدة ذاكرة Redis' },
  { port: 8080, service: 'HTTP بديل', use: 'تطبيقات وتطوير' },
  { port: 8443, service: 'HTTPS بديل', use: 'تطبيقات آمنة بديلة' },
  { port: 27017, service: 'MongoDB', use: 'قاعدة MongoDB' },
  { port: 11434, service: 'Ollama', use: 'نماذج محلية على جهازك' },
  { port: 8188, service: 'ComfyUI', use: 'توليد صور على جهازك' },
  { port: 5173, service: 'Vite', use: 'خادم تطوير المنصة' },
]

const WIN_ERRORS = [
  { code: '0x80070005', title: 'رفض الوصول', fix: 'شغّل الأمر كمسؤول، وتحقق من أذونات المجلد ومضاد الفيروسات.' },
  { code: '0x80004005', title: 'خطأ غير محدد', fix: 'أعد المحاولة بعد إعادة تشغيل الخدمة المعنية، وافحص سجل الأحداث.' },
  { code: 'DISM 0x800f081f', title: 'فشل إصلاح مكونات ويندوز', fix: 'صل الإنترنت، جرّب DISM /Online /Cleanup-Image /RestoreHealth ثم SFC /scannow.' },
  { code: 'NTFS_FILE_SYSTEM', title: 'خطأ نظام ملفات', fix: 'شغّل chkdsk C: /f من موجه مسؤول، وافحص صحة القرص SMART.' },
  { code: 'KERNEL_DATA_INPAGE_ERROR', title: 'قراءة ذاكرة/قرص فاشلة', fix: 'افحص الرام (Windows Memory Diagnostic) وحالة القرص، حدّث التعريفات.' },
  { code: 'DRIVER_IRQL_NOT_LESS_OR_EQUAL', title: 'تعريف معيب', fix: 'حدّث أو أعد تثبيت تعريف آخر مكوّن مذكور في رسالة الخطأ.' },
  { code: '0xC000021A', title: 'فشل عملية نظام أساسية', fix: 'أقلع للوضع الآمن، ألغِ آخر تغيير/برنامج مثبّت، ثم استعادة نظام.' },
  { code: 'WHEA_UNCORRECTABLE_ERROR', title: 'خطأ عتاد', fix: 'تحقق من الحرارة والرام وكرت الشاشة، حدّث BIOS والتعريفات.' },
  { code: 'INACCESSIBLE_BOOT_DEVICE', title: 'جهاز إقلاع غير متاح', fix: 'تحقق من وضع SATA/UEFI في BIOS وسلامة القرص.' },
]

const PS_TEMPLATES = [
  {
    id: 'findfile', label: 'بحث عن ملفات',
    fields: [{ key: 'path', label: 'المجلد', ph: 'C:\\Users\\Me\\Documents', def: 'C:\\Users\\Me\\Documents' }, { key: 'name', label: 'جزء من اسم الملف', ph: 'تقرير', def: 'report' }],
    build: (v) => `Get-ChildItem -Path "${v.path}" -Filter "*${v.name}*" -Recurse -ErrorAction SilentlyContinue | Select-Object FullName, Length, LastWriteTime`,
  },
  {
    id: 'killproc', label: 'إيقاف عملية بالاسم',
    fields: [{ key: 'name', label: 'اسم العملية', ph: 'notepad', def: 'notepad' }],
    build: (v) => `# يُوقف كل نوافذ ${v.name} — استخدم بحذر\nStop-Process -Name "${v.name}" -Force -ErrorAction SilentlyContinue`,
  },
  {
    id: 'testport', label: 'اختبار اتصال ومنفذ',
    fields: [{ key: 'host', label: 'المضيف', ph: '127.0.0.1', def: '127.0.0.1' }, { key: 'port', label: 'المنفذ', ph: '5173', def: '5173' }],
    build: (v) => `Test-NetConnection -ComputerName "${v.host}" -Port ${Number(v.port) || 0} -InformationLevel Detailed`,
  },
  {
    id: 'zipfolder', label: 'ضغط مجلد',
    fields: [{ key: 'path', label: 'المجلد المصدر', ph: 'C:\\data\\project', def: 'C:\\data\\project' }, { key: 'zip', label: 'ملف ZIP الناتج', ph: 'C:\\data\\project.zip', def: 'C:\\data\\project.zip' }],
    build: (v) => `Compress-Archive -Path "${v.path}" -DestinationPath "${v.zip}" -Force`,
  },
  {
    id: 'sysinfo', label: 'معلومات النظام',
    fields: [],
    build: () => `Get-ComputerInfo | Select-Object CsName, WindowsProductName, OsBuildNumber, CsNumberOfProcessors, CsTotalPhysicalMemory`,
  },
]

function PcSubnet() {
  const [ip, setIp] = useState('192.168.1.20')
  const [prefix, setPrefix] = useState(24)
  const [err, setErr] = useState('')
  const info = useMemo(() => {
    try { setErr(''); return subnetInfo(ip, prefix) } catch (e) { setErr(e.message); return null }
  }, [ip, prefix])
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-[1fr_130px]">
        <label className="block"><span className={boostLabel}>عنوان IP</span><input value={ip} onChange={(e) => setIp(e.target.value)} className={boostField} dir="ltr" aria-label="عنوان IP" /></label>
        <label className="block"><span className={boostLabel}>بادئة CIDR</span><input type="number" min="0" max="32" value={prefix} onChange={(e) => setPrefix(e.target.value)} className={boostField} dir="ltr" aria-label="بادئة CIDR" /></label>
      </div>
      <ErrorText err={err} />
      {info ? (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatMini label="الشبكة" value={info.network} />
          <StatMini label="قناع الشبكة" value={info.mask} />
          <StatMini label="البث" value={info.broadcast} />
          <StatMini label="المضيفون القابلون للاستخدام" value={info.usableHosts} hint={`المدى: ${info.firstHost} ← ${info.lastHost}`} />
        </div>
      ) : null}
    </div>
  )
}

function PcPsTemplates({ pushToast }) {
  const [tplId, setTplId] = useState('findfile')
  const tpl = PS_TEMPLATES.find((t) => t.id === tplId)
  const [values, setValues] = useState({})
  const current = { ...values }
  for (const f of tpl.fields) if (current[f.key] === undefined) current[f.key] = f.def
  const command = tpl.build(current)
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {PS_TEMPLATES.map((t) => (
          <button key={t.id} type="button" className={tplId === t.id ? boostPrimary : boostBtn} onClick={() => { setTplId(t.id); setValues({}) }}>{t.label}</button>
        ))}
      </div>
      {tpl.fields.length ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {tpl.fields.map((f) => (
            <label key={f.key} className="block">
              <span className={boostLabel}>{f.label}</span>
              <input value={current[f.key]} onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))} placeholder={f.ph} className={boostField} dir="auto" aria-label={f.label} />
            </label>
          ))}
        </div>
      ) : null}
      <pre className={`${boostOut} mt-2`} dir="ltr">{command}</pre>
      <CopyRow text={command} pushToast={pushToast} downloadName="aios-command.ps1" downloadMime="text/plain;charset=utf-8" />
    </div>
  )
}

function PcToolPanel({ active, pushToast }) {
  const [path, setPath] = useState('C:\\Users\\Me\\Documents\\مشروعي\\index.html')
  const [password, setPassword] = useState('')
  const [pwOptions, setPwOptions] = useState({ length: 16, upper: true, lower: true, digits: true, symbols: true })
  const [generated, setGenerated] = useState('')
  const [query, setQuery] = useState('')
  const [sizeValue, setSizeValue] = useState('')
  const [sizeUnit, setSizeUnit] = useState('MB')
  const [transferGB, setTransferGB] = useState(10)
  const [transferMbps, setTransferMbps] = useState(100)
  const [fileName, setFileName] = useState('')
  const [maintenance, setMaintenance] = useStoredState('aios_pc_maintenance_v1', null)
  const [emDelay, setEmDelay] = useState(5)
  const [emMode, setEmMode] = useState('pc')
  const [emProcess, setEmProcess] = useState('')
  const [schedName, setSchedName] = useState('AIOS-Backup')
  const [schedCmd, setSchedCmd] = useState('powershell -File C:\\scripts\\backup.ps1')
  const [schedTime, setSchedTime] = useState('09:00')
  const [schedFreq, setSchedFreq] = useState('daily')

  const pwInfo = useMemo(() => (password ? passwordStrength(password) : null), [password])
  const sizeOut = useMemo(() => {
    const v = Number(sizeValue) || 0
    const mult = { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }[sizeUnit] || 1
    const bytes = v * mult
    return { B: bytes, KB: bytes / 1024, MB: bytes / 1048576, GB: bytes / 1073741824, TB: bytes / 1099511627776 }
  }, [sizeValue, sizeUnit])
  const transferSeconds = (Number(transferGB) || 0) > 0 && (Number(transferMbps) || 0) > 0
    ? Math.round(((Number(transferGB) * 8 * 1024) / Number(transferMbps)) * 10) / 10 : 0
  const maintItems = maintenance || [
    { id: 'upd', text: 'تثبيت تحديثات ويندوز والتعريفات', done: false },
    { id: 'clean', text: 'تنظيف القرص من الملفات المؤقتة', done: false },
    { id: 'av', text: 'فحص مضاد الفيروسات الكامل', done: false },
    { id: 'backup', text: 'تجربة استرجاع نسخة احتياطية', done: false },
    { id: 'disk', text: 'فحص صحة القرص SMART', done: false },
    { id: 'startup', text: 'مراجعة برامج بدء التشغيل', done: false },
  ]
  const emergencyScript = emMode === 'pc'
    ? `# AIOS — إيقاف طارئ بعد ${emDelay} ثانية (ألغِ بـ Ctrl+C قبل انتهائها)\n$seconds = ${Number(emDelay) || 5}\nWrite-Host "سيُوقف الحاسوب بعد $seconds ثوانٍ..." -ForegroundColor Red\nStart-Sleep -Seconds $seconds\nStop-Computer -Force`
    : `# AIOS — إيقاف عملية بعد ${emDelay} ثانية\n$seconds = ${Number(emDelay) || 5}\nWrite-Host "ستُوقف العملية '${emProcess || 'notepad'}' بعد $seconds ثوانٍ..."\nStart-Sleep -Seconds $seconds\nStop-Process -Name "${emProcess || 'notepad'}" -Force -ErrorAction SilentlyContinue`
  const schedScript = schedFreq === 'daily'
    ? `schtasks /create /tn "${schedName}" /tr "${schedCmd}" /sc daily /st ${schedTime} /f`
    : schedFreq === 'weekly'
      ? `schtasks /create /tn "${schedName}" /tr "${schedCmd}" /sc weekly /d MON /st ${schedTime} /f`
      : `schtasks /create /tn "${schedName}" /tr "${schedCmd}" /sc once /st ${schedTime} /sd ${new Date().toLocaleDateString('en-CA')} /f`

  switch (active) {
    case 'subnet':
      return <PcSubnet />
    case 'ps':
      return <PcPsTemplates pushToast={pushToast} />
    case 'paths':
      return (
        <div>
          <label className={boostLabel} htmlFor="pc-path">المسار</label>
          <input id="pc-path" value={path} onChange={(e) => setPath(e.target.value)} className={boostField} dir="ltr" />
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <StatMini label="بصيغة POSIX (Linux/Web)" value={convertPath(path, 'posix') || '—'} />
            <StatMini label="بصيغة Windows" value={convertPath(path, 'windows') || '—'} />
          </div>
          <CopyRow text={`POSIX: ${convertPath(path, 'posix')}\nWindows: ${convertPath(path, 'windows')}`} pushToast={pushToast} />
        </div>
      )
    case 'pwcheck':
      return (
        <div>
          <label className={boostLabel} htmlFor="pc-pw">كلمة المرور أو PIN (يبقى على جهازك ولا يُرسل)</label>
          <input id="pc-pw" type="text" value={password} onChange={(e) => setPassword(e.target.value)} className={boostField} dir="ltr" autoComplete="off" />
          {pwInfo ? (
            <div className="mt-2">
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/[0.05]">
                  <div className="h-full rounded-full bg-gradient-to-l from-emerald-400 to-amber-300 transition-all" style={{ width: `${(pwInfo.score / 5) * 100}%` }} />
                </div>
                <span className="text-[12px] font-extrabold text-slate-900">{pwInfo.label}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">إنتروبيا تقديرية: {pwInfo.entropyBits} بت</p>
              {pwInfo.tips.length ? <ul className="mt-1 space-y-0.5 text-[11px] text-amber-700">{pwInfo.tips.map((t) => <li key={t}>• {t}</li>)}</ul> : <p className="mt-1 text-[11px] text-emerald-700">قوية بمعايير الفحص الأساسية.</p>}
            </div>
          ) : <p className="mt-2 text-[11px] text-slate-500">اكتب كلمة مرور لتقييمها فورًا محليًا.</p>}
        </div>
      )
    case 'pwgen':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <NumField label="طول كلمة المرور" value={pwOptions.length} onChange={(v) => setPwOptions((p) => ({ ...p, length: Math.max(4, Math.min(64, Number(v) || 16)) }))} />
            <div className="flex flex-wrap items-end gap-3 pb-1">
              {[['upper', 'كبيرة'], ['lower', 'صغيرة'], ['digits', 'أرقام'], ['symbols', 'رموز']].map(([key, label]) => (
                <label key={key} className="flex items-center gap-1.5 text-[11px] text-slate-700">
                  <input type="checkbox" checked={pwOptions[key]} onChange={(e) => setPwOptions((p) => ({ ...p, [key]: e.target.checked }))} className="h-4 w-4 accent-emerald-400" /> {label}
                </label>
              ))}
            </div>
          </div>
          <button type="button" className={`${boostPrimary} mt-2`} onClick={() => setGenerated(generatePassword({ length: pwOptions.length, uppercase: pwOptions.upper, lowercase: pwOptions.lower, digits: pwOptions.digits, symbols: pwOptions.symbols }))}>
            <Icon name="Key" size={12} /> توليد كلمة مرور
          </button>
          {generated ? <p className={`${boostOut} mt-2 font-mono`} dir="ltr">{generated}</p> : null}
          <CopyRow text={generated} pushToast={pushToast} />
        </div>
      )
    case 'shortcuts': {
      const list = WIN_SHORTCUTS.filter((s) => !query || `${s.keys} ${s.desc}`.toLowerCase().includes(query.toLowerCase()))
      return (
        <div>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="بحث في اختصارات ويندوز…" className={boostField} aria-label="بحث اختصارات ويندوز" />
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto scroll-thin">
            {list.map((s) => (
              <li key={s.keys} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
                <kbd className="shrink-0 rounded-md border border-black/10 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700" dir="ltr">{s.keys}</kbd>
                <span className="text-slate-700">{s.desc}</span>
              </li>
            ))}
          </ul>
          {!list.length ? <p className="mt-2 text-[11px] text-slate-500">لا نتائج.</p> : null}
        </div>
      )
    }
    case 'ports': {
      const list = COMMON_PORTS.filter((p) => !query || `${p.port} ${p.service} ${p.use}`.toLowerCase().includes(query.toLowerCase()))
      return (
        <div>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث برقم المنفذ أو الخدمة…" className={boostField} aria-label="بحث المنافذ" dir="auto" />
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto scroll-thin">
            {list.map((p) => (
              <li key={p.port} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
                <span className="w-16 shrink-0 font-mono font-extrabold text-emerald-700" dir="ltr">{p.port}</span>
                <span className="shrink-0 font-bold text-slate-900" dir="ltr">{p.service}</span>
                <span className="truncate text-slate-500">{p.use}</span>
              </li>
            ))}
          </ul>
          {!list.length ? <p className="mt-2 text-[11px] text-slate-500">لا نتائج.</p> : null}
        </div>
      )
    }
    case 'sizes':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-[1fr_130px]">
            <NumField label="القيمة" value={sizeValue} onChange={setSizeValue} />
            <label className="block"><span className={boostLabel}>الوحدة</span><select value={sizeUnit} onChange={(e) => setSizeUnit(e.target.value)} className={boostField} dir="ltr">{['B', 'KB', 'MB', 'GB', 'TB'].map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {Object.entries(sizeOut).map(([u, v]) => <StatMini key={u} label={u} value={v >= 1000 ? v.toExponential(2) : Math.round(v * 100) / 100} />)}
          </div>
        </div>
      )
    case 'transfer': {
      const mins = Math.floor(transferSeconds / 60)
      const secs = Math.round(transferSeconds % 60)
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <NumField label="حجم البيانات (GB)" value={transferGB} onChange={setTransferGB} />
            <NumField label="سرعة الاتصال (Mbps)" value={transferMbps} onChange={setTransferMbps} hint="سرعة واقعية غالبًا أقل من الاسمية" />
          </div>
          <p className="mt-2 rounded-xl border border-emerald-300/20 bg-emerald-400/[0.07] px-3 py-2.5 text-[13px] font-bold text-emerald-700" role="status">
            الزمن التقديري: {transferSeconds ? `${mins > 0 ? `${mins} دقيقة و` : ''}${secs} ثانية (${transferSeconds} ثانية إجمالًا)` : 'أدخل قيمًا صحيحة'}
          </p>
        </div>
      )
    }
    case 'filename': {
      const safe = safeFileName(fileName)
      return (
        <div>
          <label className={boostLabel} htmlFor="pc-filename">اسم ملف خام</label>
          <input id="pc-filename" value={fileName} onChange={(e) => setFileName(e.target.value)} placeholder={'مثال: تقرير: مشروعي/النهائي ؟.pdf'} className={boostField} dir="auto" />
          <p className="mt-2 rounded-xl border border-black/[0.08] bg-slate-100 px-3 py-2.5 text-[12px] font-bold text-emerald-700" dir="ltr" role="status">{safe}</p>
          <CopyRow text={safe} pushToast={pushToast} label="نسخ الاسم الآمن" />
        </div>
      )
    }
    case 'extcheck': {
      const info = fileExtensionRisk(fileName)
      return (
        <div>
          <label className={boostLabel} htmlFor="pc-ext">اسم ملف للفحص</label>
          <input id="pc-ext" value={fileName} onChange={(e) => setFileName(e.target.value)} placeholder="مثال: invoice.pdf.exe" className={boostField} dir="ltr" />
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <StatMini label="الامتداد" value={info.ext} />
            <StatMini label="امتداد مزدوج" value={info.doubleExtension ? 'نعم — تنبيه' : 'لا'} />
            <StatMini label="الخطورة" value={info.dangerous ? 'عالية' : 'منخفضة'} />
          </div>
          <p className={`mt-2 text-[12px] font-bold ${info.dangerous ? 'text-rose-600' : 'text-emerald-700'}`} role="status">{info.verdict}</p>
        </div>
      )
    }
    case 'errors': {
      const list = WIN_ERRORS.filter((e) => !query || `${e.code} ${e.title} ${e.fix}`.toLowerCase().includes(query.toLowerCase()))
      return (
        <div>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث برقم الخطأ أو وصفه…" className={boostField} aria-label="بحث أخطاء ويندوز" />
          <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto scroll-thin">
            {list.map((e) => (
              <li key={e.code} className="rounded-lg border border-black/[0.08] bg-black/[0.05] px-2.5 py-2 text-[11px]">
                <p><span className="font-mono font-bold text-rose-600" dir="ltr">{e.code}</span> <span className="font-bold text-slate-900">— {e.title}</span></p>
                <p className="mt-0.5 leading-relaxed text-slate-500">{e.fix}</p>
              </li>
            ))}
          </ul>
          {!list.length ? <p className="mt-2 text-[11px] text-slate-500">لا نتائج — جرّب جزءًا من الرقم مثل 8007.</p> : null}
        </div>
      )
    }
    case 'maintenance': {
      const doneCount = maintItems.filter((i) => i.done).length
      return (
        <div>
          <p className="text-[11px] text-slate-500" role="status">{doneCount} من {maintItems.length} مكتملة — تُحفظ على جهازك.</p>
          <ul className="mt-2 space-y-1.5">
            {maintItems.map((item) => (
              <li key={item.id} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-2 text-[12px]">
                <input type="checkbox" checked={item.done} onChange={(e) => setMaintenance(maintItems.map((x) => x.id === item.id ? { ...x, done: e.target.checked } : x))} className="h-4 w-4 shrink-0 accent-emerald-400" aria-label={item.text} />
                <span className={item.done ? 'text-slate-500 line-through' : 'text-slate-800'}>{item.text}</span>
              </li>
            ))}
          </ul>
          <button type="button" className={`${boostBtn} mt-2`} onClick={() => setMaintenance(maintItems.map((i) => ({ ...i, done: false })))}>تصفير القائمة</button>
        </div>
      )
    }
    case 'emergency':
      return (
        <div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={emMode === 'pc' ? boostPrimary : boostBtn} onClick={() => setEmMode('pc')}>إيقاف الحاسوب كاملًا</button>
            <button type="button" className={emMode === 'proc' ? boostPrimary : boostBtn} onClick={() => setEmMode('proc')}>إيقاف عملية محددة</button>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <NumField label="مهلة التأكيد (ثوانٍ)" value={emDelay} onChange={setEmDelay} />
            {emMode === 'proc' ? (
              <label className="block"><span className={boostLabel}>اسم العملية</span><input value={emProcess} onChange={(e) => setEmProcess(e.target.value)} placeholder="notepad" className={boostField} dir="ltr" /></label>
            ) : null}
          </div>
          <pre className={`${boostOut} mt-2`} dir="ltr">{emergencyScript}</pre>
          <CopyRow text={emergencyScript} pushToast={pushToast} downloadName="aios-emergency-stop.ps1" label="نسخ السكربت" />
          <p className="mt-1 text-[10px] text-slate-500">سكربت نصي تولّده هنا — لا يُنفّذ تلقائيًا. نزّله وشغّله يدويًا عند الحاجة فقط.</p>
        </div>
      )
    case 'scheduler':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block"><span className={boostLabel}>اسم المهمة</span><input value={schedName} onChange={(e) => setSchedName(e.target.value)} className={boostField} dir="ltr" /></label>
            <label className="block"><span className={boostLabel}>الأمر المنفّذ</span><input value={schedCmd} onChange={(e) => setSchedCmd(e.target.value)} className={boostField} dir="ltr" /></label>
            <label className="block"><span className={boostLabel}>الوقت</span><input type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className={boostField} dir="ltr" /></label>
            <label className="block"><span className={boostLabel}>التكرار</span><select value={schedFreq} onChange={(e) => setSchedFreq(e.target.value)} className={boostField}><option value="daily">يوميًا</option><option value="weekly">أسبوعيًا (الاثنين)</option><option value="once">مرة واحدة اليوم</option></select></label>
          </div>
          <pre className={`${boostOut} mt-2`} dir="ltr">{schedScript}</pre>
          <CopyRow text={schedScript} pushToast={pushToast} label="نسخ أمر الجدولة" />
        </div>
      )
    default:
      return null
  }
}

const PC_TOOLS = [
  { id: 'subnet', label: 'حاسبة الشبكة CIDR', icon: 'Globe' },
  { id: 'ps', label: 'مولّد أوامر PowerShell', icon: 'Terminal' },
  { id: 'paths', label: 'محول المسارات', icon: 'FolderOpen' },
  { id: 'pwcheck', label: 'فحص قوة كلمة المرور', icon: 'ShieldCheck' },
  { id: 'pwgen', label: 'مولّد كلمات مرور', icon: 'Key' },
  { id: 'shortcuts', label: 'اختصارات ويندوز', icon: 'Command' },
  { id: 'ports', label: 'مرجع المنافذ', icon: 'WifiOff' },
  { id: 'sizes', label: 'محول أحجام الملفات', icon: 'HardDrive' },
  { id: 'transfer', label: 'حاسبة زمن النقل', icon: 'Clock' },
  { id: 'filename', label: 'اسم ملف آمن', icon: 'FileText' },
  { id: 'extcheck', label: 'فحص امتداد خطير', icon: 'ShieldAlert' },
  { id: 'errors', label: 'أخطاء ويندوز الشائعة', icon: 'Bug' },
  { id: 'maintenance', label: 'فحص الصيانة الدورية', icon: 'ClipboardCheck' },
  { id: 'emergency', label: 'سكربت إيقاف طارئ', icon: 'Power' },
  { id: 'scheduler', label: 'منشئ مهام مجدولة', icon: 'Calendar' },
]

export function PcBoosters() {
  const { pushToast } = useApp()
  const [active, setActive] = useState('subnet')
  return (
    <div className="mt-4">
      <BoosterShell id="pc" title="أدوات كمبيوتر وشبكة سريعة" icon="Monitor">
        <ToolTabs tools={PC_TOOLS} active={active} onChange={setActive} />
        <PcToolPanel active={active} pushToast={pushToast} />
      </BoosterShell>
    </div>
  )
}

/* ================= النماذج: 15 ميزة ================= */

const MODEL_TASKS = {
  chat: { label: 'محادثة عامة', size: '7B–14B', ctx: '8K–32K', note: 'توازن بين السرعة والجودة للأسئلة اليومية والكتابة.' },
  code: { label: 'برمجة', size: '14B–32B', ctx: '32K–128K', note: 'نماذج مخصصة للكود (Coder) بسياق طويل لملفات كاملة.' },
  translate: { label: 'ترجمة وتلخيص', size: '3B–7B', ctx: '8K–16K', note: 'نماذج صغيرة سريعة كافية للترجمة والتلخيص.' },
  longdoc: { label: 'مستندات طويلة', size: '7B–14B', ctx: '64K–128K', note: 'الأولوية للسياق الطويل وذاكرة KV؛ راقب RAM.' },
  vision: { label: 'فهم صور', size: 'حسب النموذج البصري', ctx: 'متوسط', note: 'اختر نموذجًا متعدد الوسائط (vision) صغيرًا أولًا للاختبار.' },
}

function PhoneModelsPanel({ pushToast }) {
  const [runtime, setRuntime] = useState(null)
  const [modelId, setModelId] = useState(PHONE_MODELS[0].id)
  const [status, setStatus] = useState('idle')
  const [progress, setProgress] = useState(null)
  const [deviceUsed, setDeviceUsed] = useState('')
  const [question, setQuestion] = useState('ما عاصمة فرنسا؟ أجب في سطر واحد.')
  const [answer, setAnswer] = useState('')
  const [errorText, setErrorText] = useState('')
  const filesRef = useRef(new Map())
  useEffect(() => {
    detectPhoneRuntime().then((r) => { setRuntime(r); setModelId(recommendedPhoneModel(r).id) }).catch(() => {})
  }, [])
  const model = PHONE_MODELS.find((m) => m.id === modelId) || PHONE_MODELS[0]
  const loadModel = async () => {
    setErrorText('')
    setStatus('loading')
    setAnswer('')
    setProgress(null)
    filesRef.current = new Map()
    try {
      const engine = await getPhoneEngine()
      try { engine.dispose() } catch { /* ignore */ }
      const info = await engine.load(model.repo, (p) => {
        if (p && p.file) {
          filesRef.current.set(p.file, { loaded: p.loaded || 0, total: p.total || 0, pct: p.progress || 0 })
          let loaded = 0
          let total = 0
          let maxPct = 0
          filesRef.current.forEach((v) => { loaded += v.loaded; total += v.total; maxPct = Math.max(maxPct, v.pct || 0) })
          setProgress({ pct: total ? Math.round((loaded / total) * 100) : Math.round(maxPct), file: p.file })
        }
      })
      setDeviceUsed(`${info.device} · ${info.dtype}`)
      setStatus('ready')
      pushToast(`حُمّل نموذج ${model.label} على جهازك بنجاح`, 'ok')
    } catch (e) {
      setStatus('error')
      setErrorText(String(e?.message || e).slice(0, 300))
    }
  }
  const ask = async () => {
    if (status !== 'ready') return
    const q = question.trim()
    if (!q) return
    setErrorText('')
    setAnswer('')
    setStatus('generating')
    try {
      await (await getPhoneEngine()).generate([
        { role: 'system', content: 'أنت مساعد عربي موجز ودقيق ومفيد. أجب باختصار واضح.' },
        { role: 'user', content: q },
      ], 160, (t) => setAnswer((p) => p + t))
      setStatus('ready')
    } catch (e) {
      setStatus('ready')
      setErrorText(String(e?.message || e).slice(0, 300))
    }
  }
  const clearAll = async () => {
    try { (await getPhoneEngine()).terminate() } catch { /* ignore */ }
    await clearPhoneModelCache()
    setStatus('idle')
    setProgress(null)
    setAnswer('')
    setDeviceUsed('')
    pushToast('حُذف النموذج من مخزن المتصفح على جهازك', 'ok')
  }
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-4">
        <StatMini label="WebGPU على جهازك" value={runtime ? (runtime.webGpuAdapter ? 'متاح وسريع' : runtime.hasWebGpu ? 'واجهة بلا محول' : 'غير متاح (WASM)') : 'يفحص…'} />
        <StatMini label="أنوية المعالج" value={runtime ? (runtime.cores || '—') : '—'} />
        <StatMini label="رام الجهاز التقريبي" value={runtime?.deviceMemoryGB ? `${runtime.deviceMemoryGB} GB` : 'غير مُعلن'} />
        <StatMini label="مساحة متصفح حرة تقديريًا" value={runtime?.storageEstimateMB ? `${runtime.storageEstimateMB} MB` : '—'} />
      </div>
      {runtime ? (
        <p className="mt-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-500" dir="ltr">
          {runtime.isSecureContext ? 'HTTPS ✓' : 'HTTPS ✗'} · {runtime.crossOriginIsolated ? 'COOP/COEP ✓' : 'COOP/COEP ✗ (WASM بخيط واحد)'} · {runtime.userAgentShort}
        </p>
      ) : null}
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">هذه النماذج تعمل **داخل متصفح جهازك** (هاتف أو حاسوب) عبر WebGPU/WASM دون أي مفتاح أو خادم: تُنزّل مرة واحدة إلى مخزن المتصفح ثم تعمل محليًا حتى دون إنترنت.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {PHONE_MODELS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => { setModelId(m.id); setStatus('idle'); setAnswer(''); setProgress(null) }}
            aria-pressed={modelId === m.id}
            className={`rounded-xl border p-3 text-right transition ${modelId === m.id ? 'border-emerald-400/50 bg-emerald-500/[0.12]' : 'border-black/[0.08] bg-black/[0.05] hover:bg-black/[0.05]'}`}
          >
            <span className="block text-[12px] font-extrabold text-slate-900">{m.label}</span>
            <span className="mt-0.5 block text-[10.5px] leading-relaxed text-slate-500">{m.desc}</span>
            <span className="mt-1.5 block text-[10px] font-bold text-emerald-700" dir="ltr">{runtime?.webGpuAdapter ? m.sizeWebGpuMB : m.sizeWasmMB} MB · RAM ~{m.minRamGB}GB · {m.license}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button type="button" className={boostPrimary} disabled={status === 'loading' || status === 'generating'} onClick={loadModel}>
          <Icon name="Download" size={13} /> {status === 'loading' ? 'يُنزّل النموذج إلى الجهاز…' : status === 'ready' || status === 'generating' ? 'النموذج جاهز على الجهاز' : `تنزيل وتشغيل ${model.label.split('—')[0].trim()}`}
        </button>
        <button type="button" className={boostBtn} onClick={clearAll}><Icon name="Trash2" size={12} /> حذف النموذج من الجهاز</button>
        {deviceUsed ? <span className="inline-flex items-center rounded-lg border border-emerald-300/25 bg-emerald-400/10 px-2.5 py-1.5 text-[10.5px] font-bold text-emerald-700" dir="ltr">{deviceUsed}</span> : null}
      </div>
      {progress ? (
        <div className="mt-2">
          <div className="h-2 overflow-hidden rounded-full bg-black/[0.05]">
            <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${progress.pct}%` }} />
          </div>
          <p className="mt-1 truncate text-[10px] text-slate-500" dir="ltr">{progress.pct}% · {progress.file}</p>
        </div>
      ) : null}
      <ErrorText err={errorText} />
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') ask() }} className={boostField} placeholder="اسأل نموذج الهاتف المحلي…" aria-label="سؤال لنموذج الهاتف" />
        <button type="button" className={boostPrimary} disabled={status !== 'ready'} onClick={ask}><Icon name="Send" size={13} /> {status === 'generating' ? 'يُجيب محليًا…' : 'اسأل النموذج'}</button>
      </div>
      {answer ? <p className={`${boostOut} mt-2`}>{answer}</p> : null}
      {status === 'ready' && !answer ? <p className="mt-2 text-[10.5px] text-slate-500">النموذج يعمل الآن على جهازك — اسأله أي شيء وستظهر الإجابة مولّدة محليًا دون أي خادم.</p> : null}
    </div>
  )
}

function ModelsToolPanel({ active, pushToast }) {
  const { ollama, refreshOllama } = useApp()
  const [params, setParams] = useState(7)
  const [bits, setBits] = useState(4.8)
  const [layers, setLayers] = useState(32)
  const [hidden, setHidden] = useState(4096)
  const [ctx, setCtx] = useState(8192)
  const [dtype, setDtype] = useState(2)
  const [genTokens, setGenTokens] = useState(500)
  const [genSpeed, setGenSpeed] = useState(20)
  const [cmpA, setCmpA] = useState({ name: 'نموذج أ', params: 7, ctx: 32768, speed: 25 })
  const [cmpB, setCmpB] = useState({ name: 'نموذج ب', params: 14, ctx: 32768, speed: 12 })
  const [taskKey, setTaskKey] = useState('chat')
  const [modelName, setModelName] = useState('qwen2.5-coder:7b')
  const [hfRef, setHfRef] = useState('')
  const [hfResult, setHfResult] = useState(null)
  const [hfError, setHfError] = useState('')
  const [hourly, setHourly] = useState(0.2)
  const [hoursDay, setHoursDay] = useState(24)
  const [paramInput, setParamInput] = useState('')
  const [ramInput, setRamInput] = useState(32)
  const [trial, setTrial] = useState({ model: '', rating: 3, note: '' })
  const [trials, setTrials] = useStoredState('aios_model_trials_v1', [])
  const [fit, setFit] = useState({ modelGB: 5, ramGB: 32, vramGB: 8 })

  const sizeGB = modelSizeGB(params, bits)
  const kvGB = kvCacheGB({ layers, hiddenDim: hidden, contextTokens: ctx, dtypeBytes: dtype })
  const genSec = generationSeconds(genTokens, genSpeed)
  const cost = cloudMonthlyCost(hourly, hoursDay)
  const fitResult = fitAssessment(fit)
  const paramParsed = useMemo(() => {
    const m = String(paramInput).trim().match(/^(\d+(?:\.\d+)?)\s*([bmk])?$/i)
    if (!m) return null
    const num = Number(m[1])
    const unit = (m[2] || 'b').toLowerCase()
    const billions = unit === 'b' ? num : unit === 'm' ? num / 1000 : num * 1000
    return { billions, millions: billions * 1000, fp16GB: modelSizeGB(billions, 16), q4GB: modelSizeGB(billions, 4.8) }
  }, [paramInput])

  switch (active) {
    case 'phone':
      return <PhoneModelsPanel pushToast={pushToast} />
    case 'list': {
      const models = ollama?.models || []
      return (
        <div>
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[11px] text-slate-500" role="status">{ollama?.status === 'online' ? `متصل — ${models.length} نموذج على Ollama` : 'Ollama غير متصل حاليًا — شغّله ثم أعد الفحص.'}</p>
            <button type="button" className={boostBtn} onClick={() => refreshOllama?.(true)}><Icon name="RefreshCw" size={12} /> إعادة فحص</button>
          </div>
          {models.length ? (
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto scroll-thin">
              {models.map((m) => (
                <li key={m.name} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
                  <span className="min-w-0 flex-1 truncate font-bold text-slate-900" dir="ltr">{m.name}</span>
                  {typeof m.size === 'number' ? <span className="shrink-0 text-slate-500" dir="ltr">{(m.size / 1073741824).toFixed(2)} GB</span> : null}
                  {m.details?.parameterSize ? <span className="shrink-0 text-slate-500" dir="ltr">{m.details.parameterSize}</span> : null}
                  <button type="button" aria-label={`نسخ أمر تشغيل ${m.name}`} className="shrink-0 text-slate-500 hover:text-slate-900" onClick={() => copyText(`ollama run ${m.name}`, pushToast)}><Icon name="Copy" size={12} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-[11px] text-slate-500">لا نماذج مقروءة بعد.</p>}
        </div>
      )
    }
    case 'size':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <NumField label="عدد المعاملات (B)" value={params} onChange={setParams} />
            <label className="block"><span className={boostLabel}>دقة الأوزان (بت لكل وزن)</span>
              <select value={bits} onChange={(e) => setBits(Number(e.target.value))} className={boostField} dir="ltr">
                <option value={16}>F16 — 16 بت</option><option value={8}>Q8 — 8 بت</option><option value={6.5}>Q6 — ~6.5 بت</option><option value={5.5}>Q5 — ~5.5 بت</option><option value={4.8}>Q4 — ~4.8 بت</option><option value={3.9}>Q3 — ~3.9 بت</option>
              </select>
            </label>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <StatMini label="حجم الأوزان التقديري" value={`${sizeGB} GB`} hint="دون ذاكرة سياق/تشغيل" />
            <StatMini label="مع هامش تشغيل +20%" value={`${Math.round(sizeGB * 1.2 * 100) / 100} GB`} />
            <StatMini label="F16 الكامل لنفس الحجم" value={`${modelSizeGB(params, 16)} GB`} />
          </div>
        </div>
      )
    case 'kv':
      return (
        <div>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <NumField label="عدد الطبقات" value={layers} onChange={setLayers} />
            <NumField label="بُعد مخفي (hidden)" value={hidden} onChange={setHidden} />
            <NumField label="tokens السياق" value={ctx} onChange={setCtx} />
            <label className="block"><span className={boostLabel}>بايتات KV</span><select value={dtype} onChange={(e) => setDtype(Number(e.target.value))} className={boostField} dir="ltr"><option value={2}>FP16 — 2</option><option value={1}>INT8 — 1</option></select></label>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <StatMini label="ذاكرة KV عند السياق الكامل" value={`${kvGB} GB`} hint="تقريب: طبقتان × طبقات × سياق × بُعد" />
            <StatMini label="لكل 1000 token" value={`${Math.round((kvGB / Math.max(1, Number(ctx) || 1)) * 1000 * 1000) / 1000} MB`} />
            <StatMini label="كل الأوزان (7B Q4) للتوازن" value={`${modelSizeGB(7, 4.8)} GB`} />
          </div>
        </div>
      )
    case 'vram':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-3">
            <NumField label="حجم النموذج GB" value={fit.modelGB} onChange={(v) => setFit((f) => ({ ...f, modelGB: Number(v) || 0 }))} />
            <NumField label="ذاكرة KV تقديرية GB" value={kvGB} onChange={() => {}} hint="من حاسبة KV" />
            <NumField label="هامش CUDA/إطار GB" value={0.8} onChange={() => {}} />
          </div>
          <p className="mt-2 rounded-xl border border-emerald-300/20 bg-emerald-400/[0.07] px-3 py-2.5 text-[13px] font-bold text-emerald-700" role="status">
            إجمالي VRAM تقديري: {Math.round(((Number(fit.modelGB) || 0) + kvGB + 0.8) * 100) / 100} GB
          </p>
          <p className="mt-1 text-[10px] text-slate-500">غيّر حجم النموذج في الأعلى (أو من حاسبة الحجم) وعدّل مدخلات KV من تبويبها.</p>
        </div>
      )
    case 'speed':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <NumField label="طول الرد (tokens)" value={genTokens} onChange={setGenTokens} />
            <NumField label="سرعة التوليد (token/ثانية)" value={genSpeed} onChange={setGenSpeed} />
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <StatMini label="زمن الرد" value={genSec !== null ? `${genSec} ثانية` : '—'} />
            <StatMini label="لرد من 2000 token" value={generationSeconds(2000, genSpeed) !== null ? `${generationSeconds(2000, genSpeed)} ثانية` : '—'} />
            <StatMini label="tokens في الدقيقة" value={Math.round((Number(genSpeed) || 0) * 60)} />
          </div>
        </div>
      )
    case 'compare': {
      const row = (label, a, b) => (
        <li className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
          <span className="w-20 shrink-0 text-slate-500">{label}</span>
          <span className="flex-1 truncate font-bold text-slate-900" dir="ltr">{a}</span>
          <span className="flex-1 truncate font-bold text-slate-900" dir="ltr">{b}</span>
        </li>
      )
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            {[['A', cmpA, setCmpA], ['B', cmpB, setCmpB]].map(([tag, val, setter]) => (
              <div key={tag} className="space-y-2 rounded-xl border border-black/[0.08] p-2.5">
                <input value={val.name} onChange={(e) => setter((p) => ({ ...p, name: e.target.value }))} className={boostField} aria-label={`اسم النموذج ${tag}`} />
                <NumField label="المعاملات (B)" value={val.params} onChange={(v) => setter((p) => ({ ...p, params: Number(v) || 0 }))} />
                <NumField label="سياق (tokens)" value={val.ctx} onChange={(v) => setter((p) => ({ ...p, ctx: Number(v) || 0 }))} />
                <NumField label="سرعة (token/ث)" value={val.speed} onChange={(v) => setter((p) => ({ ...p, speed: Number(v) || 0 }))} />
              </div>
            ))}
          </div>
          <ul className="mt-2 space-y-1">
            {row('الحجم Q4', `${modelSizeGB(cmpA.params, 4.8)} GB`, `${modelSizeGB(cmpB.params, 4.8)} GB`)}
            {row('السياق', String(cmpA.ctx), String(cmpB.ctx))}
            {row('زمن 500 token', `${generationSeconds(500, cmpA.speed)} ث`, `${generationSeconds(500, cmpB.speed)} ث`)}
            {row('الخلاصة', cmpA.params <= cmpB.params ? 'أ أخف' : 'ب أخف', cmpB.params <= cmpA.params ? 'ب أخف' : 'أ أخف')}
          </ul>
        </div>
      )
    }
    case 'chooser': {
      const task = MODEL_TASKS[taskKey]
      return (
        <div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(MODEL_TASKS).map(([key, t]) => (
              <button key={key} type="button" className={taskKey === key ? boostPrimary : boostBtn} onClick={() => setTaskKey(key)}>{t.label}</button>
            ))}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <StatMini label="الحجم المقترح" value={task.size} />
            <StatMini label="السياق المقترح" value={task.ctx} />
            <StatMini label="الملاحظة" value={task.note} />
          </div>
        </div>
      )
    }
    case 'cmd':
      return (
        <div>
          <label className={boostLabel} htmlFor="model-cmd-name">اسم النموذج (Ollama)</label>
          <input id="model-cmd-name" value={modelName} onChange={(e) => setModelName(e.target.value)} className={boostField} dir="ltr" />
          <pre className={`${boostOut} mt-2`} dir="ltr">{`# سحب النموذج ثم تشغيله\nollama pull ${modelName || 'MODEL'}\nollama run ${modelName || 'MODEL'}\n\n# معلومات وحجم\nollama show ${modelName || 'MODEL'}\n\n# حذف عند الحاجة\nollama rm ${modelName || 'MODEL'}`}</pre>
          <CopyRow text={`ollama pull ${modelName}\nollama run ${modelName}`} pushToast={pushToast} downloadName="aios-ollama-commands.sh" label="نسخ أوامر التشغيل" />
        </div>
      )
    case 'hf':
      return (
        <div>
          <label className={boostLabel} htmlFor="hf-ref">رابط أو مرجع HuggingFace</label>
          <input id="hf-ref" value={hfRef} onChange={(e) => setHfRef(e.target.value)} placeholder="https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/..." className={boostField} dir="ltr" />
          <button type="button" className={`${boostPrimary} mt-2`} onClick={() => {
            try { setHfResult(parseHFModelRef(hfRef)); setHfError('') } catch (e) { setHfResult(null); setHfError(e.message) }
          }}>تحليل المرجع</button>
          <ErrorText err={hfError} />
          {hfResult ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <StatMini label="المالك/المستودع" value={`${hfResult.owner}/${hfResult.model}`} />
              <StatMini label="الملف" value={hfResult.file} />
              <StatMini label="التكميم والخجم المتوقعان" value={`${hfResult.quantGuess} · ${hfResult.paramsGuess}`} />
            </div>
          ) : null}
        </div>
      )
    case 'quant':
      return (
        <div>
          <div className="mb-2 max-w-xs"><NumField label="عدد المعاملات (B) للمقارنة" value={params} onChange={setParams} /></div>
          <ul className="space-y-1">
            {[['F16', 16, 'جودة مرجعية كاملة', 'الأكبر والأبطأ ذاكرةً'], ['Q8_0', 8, 'شبه كاملة', 'أفضل جودة عملية'], ['Q6_K', 6.5, 'عالية جدًا', 'توازن ممتاز'], ['Q5_K_M', 5.5, 'عالية', 'أصغر بجودة قريبة'], ['Q4_K_M', 4.8, 'جيدة', 'الأشهر على الأجهزة المنزلية'], ['Q3_K_M', 3.9, 'مقبولة', 'لأضيق الذاكرات']].map(([name, bitsValue, quality, note]) => (
              <li key={name} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
                <span className="w-16 shrink-0 font-mono font-extrabold text-emerald-700" dir="ltr">{name}</span>
                <span className="shrink-0 text-slate-900" dir="ltr">{modelSizeGB(params, bitsValue)} GB</span>
                <span className="shrink-0 text-slate-500">{quality}</span>
                <span className="truncate text-slate-500">{note}</span>
              </li>
            ))}
          </ul>
        </div>
      )
    case 'cloud':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <NumField label="السعر بالساعة (دولار)" value={hourly} onChange={setHourly} />
            <NumField label="ساعات التشغيل يوميًا" value={hoursDay} onChange={(v) => setHoursDay(Math.max(0, Math.min(24, Number(v) || 0)))} />
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <StatMini label="تكلفة اليوم" value={`$${cost.perDay}`} />
            <StatMini label="تكلفة 30 يومًا" value={`$${cost.perMonth}`} />
            <StatMini label="تكلفة الساعة" value={`$${Number(hourly) || 0}`} />
          </div>
          <p className="mt-1 text-[10px] text-slate-500">تقدير حسابي فقط — تحقق من سعر المزود الفعلي وحدود الاستخدام المجاني.</p>
        </div>
      )
    case 'param':
      return (
        <div>
          <label className={boostLabel} htmlFor="param-input">اكتب الحجم مثل 7B أو 13b أو 500M</label>
          <input id="param-input" value={paramInput} onChange={(e) => setParamInput(e.target.value)} placeholder="7B" className={boostField} dir="ltr" />
          {paramParsed ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-4">
              <StatMini label="بالمليارات" value={`${paramParsed.billions}B`} />
              <StatMini label="بالملايين" value={`${Math.round(paramParsed.millions * 10) / 10}M`} />
              <StatMini label="F16" value={`${paramParsed.fp16GB} GB`} />
              <StatMini label="Q4 تقديري" value={`${paramParsed.q4GB} GB`} />
            </div>
          ) : <p className="mt-2 text-[11px] text-slate-500">مثال: 7B، 1.5B، 500M</p>}
        </div>
      )
    case 'ctx':
      return (
        <div>
          <div className="max-w-xs"><NumField label="RAM الجهاز (GB)" value={ramInput} onChange={setRamInput} /></div>
          <ul className="mt-2 space-y-1">
            {[4096, 8192, 16384, 32768, 65536, 131072].map((c) => {
              const need = Math.round((modelSizeGB(params, bits) + kvCacheGB({ layers, hiddenDim: hidden, contextTokens: c, dtypeBytes: dtype }) + 1) * 10) / 10
              const ok = need <= (Number(ramInput) || 0)
              return (
                <li key={c} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
                  <span className="font-mono font-bold text-slate-900" dir="ltr">{c.toLocaleString('en')} token</span>
                  <span className="text-slate-500" dir="ltr">~{need} GB</span>
                  <span className={`ms-auto font-bold ${ok ? 'text-emerald-700' : 'text-rose-600'}`}>{ok ? 'ضمن RAM' : 'يتجاوز RAM'}</span>
                </li>
              )
            })}
          </ul>
          <p className="mt-1 text-[10px] text-slate-500">تقدير لنموذج {params}B بدقة {bits} بت مع KV الحالي (عدّله من تبويب KV).</p>
        </div>
      )
    case 'trials':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-[1fr_110px_auto]">
            <input value={trial.model} onChange={(e) => setTrial((t) => ({ ...t, model: e.target.value }))} placeholder="اسم النموذج" className={boostField} dir="ltr" aria-label="نموذج التجربة" />
            <label className="block"><span className={boostLabel}>تقييم 1-5</span><select value={trial.rating} onChange={(e) => setTrial((t) => ({ ...t, rating: Number(e.target.value) }))} className={boostField} dir="ltr">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            <button type="button" className={`${boostPrimary} self-end`} onClick={() => { if (!trial.model.trim()) return; setTrials((p) => [{ ...trial, id: `t_${Date.now()}`, at: new Date().toLocaleDateString('ar') }, ...p]); setTrial({ model: '', rating: 3, note: '' }) }}>تسجيل</button>
          </div>
          <input value={trial.note} onChange={(e) => setTrial((t) => ({ ...t, note: e.target.value }))} placeholder="ملاحظة التجربة (سرعة/جودة/استخدام)" className={`${boostField} mt-2`} aria-label="ملاحظة التجربة" />
          <ul className="mt-2 space-y-1.5">
            {trials.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 text-[11px]">
                <span className="min-w-0 flex-1 truncate font-bold text-slate-900" dir="ltr">{t.model}</span>
                <span className="shrink-0 text-amber-700" dir="ltr">{'★'.repeat(t.rating)}{'☆'.repeat(5 - t.rating)}</span>
                {t.note ? <span className="max-w-[40%] truncate text-slate-500">{t.note}</span> : null}
                <button type="button" aria-label="حذف التجربة" className="shrink-0 text-slate-500 hover:text-rose-600" onClick={() => setTrials((p) => p.filter((x) => x.id !== t.id))}><Icon name="Trash2" size={13} /></button>
              </li>
            ))}
          </ul>
          {!trials.length ? <p className="mt-2 text-[11px] text-slate-500">لا تجارب مسجلة بعد.</p> : null}
        </div>
      )
    case 'fit':
      return (
        <div>
          <div className="grid gap-2 sm:grid-cols-3">
            <NumField label="حجم النموذج (GB)" value={fit.modelGB} onChange={(v) => setFit((f) => ({ ...f, modelGB: Number(v) || 0 }))} />
            <NumField label="RAM الجهاز (GB)" value={fit.ramGB} onChange={(v) => setFit((f) => ({ ...f, ramGB: Number(v) || 0 }))} />
            <NumField label="VRAM كرت الشاشة (GB)" value={fit.vramGB} onChange={(v) => setFit((f) => ({ ...f, vramGB: Number(v) || 0 }))} />
          </div>
          <p className={`mt-2 rounded-xl border px-3 py-2.5 text-[13px] font-bold ${fitResult.level === 'ideal' ? 'border-emerald-300/25 bg-emerald-400/[0.08] text-emerald-700' : fitResult.level === 'risk' ? 'border-rose-300/25 bg-rose-500/[0.08] text-rose-600' : 'border-amber-300/25 bg-amber-400/[0.08] text-amber-700'}`} role="status">
            {fitResult.verdict}
          </p>
        </div>
      )
    default:
      return null
  }
}

const MODEL_TOOLS = [
  { id: 'list', label: 'نماذج Ollama المتصلة', icon: 'Cpu' },
  { id: 'size', label: 'حاسبة حجم النموذج', icon: 'HardDrive' },
  { id: 'kv', label: 'ذاكرة KV والسياق', icon: 'Database' },
  { id: 'vram', label: 'تقدير VRAM', icon: 'Gauge' },
  { id: 'speed', label: 'زمن التوليد', icon: 'Clock' },
  { id: 'compare', label: 'مقارنة نموذجين', icon: 'GitCompare' },
  { id: 'chooser', label: 'اختيار حسب المهمة', icon: 'Compass' },
  { id: 'cmd', label: 'أوامر Ollama', icon: 'Terminal' },
  { id: 'hf', label: 'محلل رابط HuggingFace', icon: 'Globe' },
  { id: 'quant', label: 'جدول الكمّية Quant', icon: 'Layers' },
  { id: 'cloud', label: 'تكلفة سحابة تقديرية', icon: 'Cloud' },
  { id: 'param', label: 'محول حجم المعاملات', icon: 'Calculator' },
  { id: 'ctx', label: 'سياق مقترح حسب RAM', icon: 'Database' },
  { id: 'trials', label: 'سجل تجارب النماذج', icon: 'ClipboardList' },
  { id: 'fit', label: 'فحص توافق الجهاز', icon: 'ShieldCheck' },
  { id: 'phone', label: 'نماذج الهاتف (على الجهاز)', icon: 'Smartphone' },
]

export function ModelsBoosters() {
  const { pushToast } = useApp()
  const [active, setActive] = useState('list')
  return (
    <BoosterShell id="models" title="حاسبات وأدوات النماذج المحلية" icon="Cpu">
      <ToolTabs tools={MODEL_TOOLS} active={active} onChange={setActive} />
      <ModelsToolPanel active={active} pushToast={pushToast} />
    </BoosterShell>
  )
}
