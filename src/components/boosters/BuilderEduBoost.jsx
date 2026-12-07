import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon'
import { useApp } from '../../hooks/useAppState'
import {
  BoosterShell, ToolTabs, StatMini, CopyRow,
  boostBtn, boostPrimary, boostField, boostLabel, boostOut,
  useStoredState, downloadTextFile, copyText,
} from './BoostShared'
import {
  analyzeProjectFiles, minifyHtml, generateReadme, buildManifest, buildRobotsTxt,
  buildFaviconSvg, buildDeployInfo, frequentWords, extractiveSummary, readabilityEstimate,
  comprehensionQuestions, definitionsFromText, timelineFromText, trueFalseFromText,
  splitSentences, studyPlanDays, computeProjectScores,
} from '../../lib/sectionBoosters'
import { BUILDER_TEMPLATES, DESIGN_PALETTES, generateDesignTokens, pickBuilderModel } from '../../lib/builder-protocol'

function fmtBytes(bytes) {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function EmptyNote({ children }) {
  return <p className="text-[11px] leading-relaxed text-slate-500">{children}</p>
}

/* ================= الاستوديو (Builder): 15 ميزة ================= */

const BUILDER_TOOLS = [
  { id: 'analyze', label: 'تحليل الملفات', icon: 'BarChart3' },
  { id: 'security', label: 'فحص أمني', icon: 'ShieldCheck' },
  { id: 'external', label: 'مصادر خارجية', icon: 'Globe' },
  { id: 'a11y', label: 'الوصولية', icon: 'Accessibility' },
  { id: 'seo', label: 'SEO', icon: 'Search' },
  { id: 'colors', label: 'الألوان', icon: 'Palette' },
  { id: 'readme', label: 'README', icon: 'FileText' },
  { id: 'manifest', label: 'Manifest', icon: 'Smartphone' },
  { id: 'robots', label: 'Robots.txt', icon: 'Bot' },
  { id: 'favicon', label: 'Favicon', icon: 'Image' },
  { id: 'minify', label: 'ضغط الملف النشط', icon: 'FileCode2' },
  { id: 'structure', label: 'بنية الصفحة', icon: 'ListTree' },
  { id: 'broken', label: 'روابط داخلية', icon: 'Link2' },
  { id: 'complexity', label: 'تعقيد الكود', icon: 'Gauge' },
  { id: 'deployinfo', label: 'معلومات النشر', icon: 'Rocket' },
  { id: 'templates', label: 'قوالب تطبيقات كاملة', icon: 'LayoutTemplate' },
  { id: 'design', label: 'نظام التصميم', icon: 'Palette' },
  { id: 'scores', label: 'درجات الجودة', icon: 'Gauge' },
  { id: 'bestmodel', label: 'النموذج المحلي الأقوى', icon: 'Cpu' },
  { id: 'appicon', label: 'أيقونة التطبيق', icon: 'Image' },
]

function BuilderTool({ active, files, activeFile, projectTitle, pushToast, onApplyFiles, bestModel, currentModel, onApplyModel }) {
  const [paletteId, setPaletteId] = useState('emerald')
  const [iconLetter, setIconLetter] = useState('A')
  const [iconPaletteId, setIconPaletteId] = useState('emerald')
  const iconCanvasRef = useRef(null)
  useEffect(() => {
    if (active !== 'appicon') return
    const cv = iconCanvasRef.current
    if (!cv) return
    const pal = DESIGN_PALETTES.find((p) => p.id === iconPaletteId) || DESIGN_PALETTES[0]
    const ctx = cv.getContext('2d')
    const grad = ctx.createLinearGradient(0, 0, 512, 512)
    grad.addColorStop(0, pal.primary)
    grad.addColorStop(1, pal.accent)
    ctx.clearRect(0, 0, 512, 512)
    ctx.fillStyle = grad
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(0, 0, 512, 512, 96)
    else ctx.rect(0, 0, 512, 512)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.font = '800 260px Tahoma, Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(iconLetter || 'A').slice(0, 2), 256, 272)
  }, [active, iconLetter, iconPaletteId])
  const analysis = useMemo(() => analyzeProjectFiles(files), [files])
  const activeContent = useMemo(() => {
    const found = (files || []).find((f) => f.name === activeFile)
    return found ? String(found.content || '') : (files?.[0] ? String(files[0].content || '') : '')
  }, [files, activeFile])
  const activeName = (files || []).find((f) => f.name === activeFile)?.name || files?.[0]?.name || '—'
  const minified = useMemo(() => (active === 'minify' ? minifyHtml(activeContent) : ''), [active, activeContent])
  const structure = useMemo(() => {
    const joined = (files || []).map((f) => String(f.content || '')).join('\n')
    const count = (re) => (joined.match(re) || []).length
    return {
      headings: analysis.headings,
      buttons: count(/<button\b/gi),
      links: count(/<a\b[^>]*href=/gi),
      images: count(/<img\b/gi),
      inputs: count(/<input\b/gi),
      forms: count(/<form\b/gi),
      sections: count(/<section\b/gi),
    }
  }, [files, analysis.headings])

  switch (active) {
    case 'analyze':
      return (
        <div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatMini label="ملفات" value={analysis.totalFiles} />
            <StatMini label="أسطر إجمالية" value={analysis.totalLines} />
            <StatMini label="حجم إجمالي" value={fmtBytes(analysis.totalBytes)} />
            <StatMini label="دوال/أسهم" value={analysis.functionCount} />
          </div>
          <ul className="mt-2 space-y-1">
            {analysis.perFile.map((f) => (
              <li key={f.name} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
                <span className="min-w-0 flex-1 truncate text-slate-200" dir="ltr">{f.name}</span>
                <span className="shrink-0 text-slate-500" dir="ltr">{f.lines} سطر</span>
                <span className="shrink-0 font-bold text-slate-100" dir="ltr">{fmtBytes(f.bytes)}</span>
              </li>
            ))}
          </ul>
          {!analysis.totalFiles ? <EmptyNote>لا ملفات في المشروع بعد — ولّد مشروعًا أولًا.</EmptyNote> : null}
        </div>
      )
    case 'security':
      return (
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-bold text-slate-300">أسرار محتملة (لا تُعرض القيم):</p>
            {analysis.secretFindings.length ? (
              <ul className="mt-1.5 space-y-1">
                {analysis.secretFindings.map((s, i) => (
                  <li key={i} className="flex items-center gap-2 rounded-lg border border-rose-400/25 bg-rose-500/[0.08] px-2.5 py-1.5 text-[11px] text-rose-200">
                    <Icon name="ShieldAlert" size={13} className="shrink-0" />
                    <span dir="ltr" className="truncate">{s.file}</span><span>— {s.type}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1 text-[11px] text-emerald-300">لم تُكتشف أسرار واضحة في الكود.</p>}
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-300">روابط غير آمنة HTTP:</p>
            {analysis.insecure.length ? (
              <ul className="mt-1.5 space-y-1">
                {analysis.insecure.map((u, i) => <li key={i} className="truncate rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-amber-200" dir="ltr">{u}</li>)}
              </ul>
            ) : <p className="mt-1 text-[11px] text-slate-400">لا روابط HTTP مكشوفة.</p>}
          </div>
        </div>
      )
    case 'external':
      return analysis.external.length ? (
        <div>
          <ul className="max-h-56 space-y-1 overflow-y-auto scroll-thin">
            {analysis.external.map((u, i) => (
              <li key={i} className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                <a href={u} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[11px] text-sky-300 hover:underline" dir="ltr">{u}</a>
                <button type="button" aria-label="نسخ الرابط" className="shrink-0 text-slate-400 hover:text-white" onClick={() => copyText(u, pushToast)}><Icon name="Copy" size={12} /></button>
              </li>
            ))}
          </ul>
          <CopyRow text={analysis.external.join('\n')} pushToast={pushToast} label="نسخ كل المصادر" />
        </div>
      ) : <EmptyNote>لا مصادر خارجية (صور/سكربتات/روابط) في المشروع.</EmptyNote>
    case 'a11y':
      return analysis.a11y.length ? (
        <ul className="space-y-1">
          {analysis.a11y.map((issue, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg border border-amber-300/25 bg-amber-400/[0.07] px-2.5 py-1.5 text-[11px] text-amber-100">
              <Icon name="Accessibility" size={13} className="shrink-0" /> {issue}
            </li>
          ))}
        </ul>
      ) : <p className="text-[11px] text-emerald-300">لا مشاكل وصولية واضحة في الفحص الأساسي.</p>
    case 'seo': {
      const rows = [
        ['عنوان الصفحة <title>', analysis.seo.hasTitle],
        ['وصف تعريفي meta description', analysis.seo.hasMetaDescription],
        ['إعدادات العرض viewport', analysis.seo.hasViewport],
        ['لغة الصفحة lang', analysis.seo.hasLang],
      ]
      return (
        <ul className="space-y-1">
          {rows.map(([label, ok]) => (
            <li key={label} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[12px]">
              <Icon name={ok ? 'CheckCircle2' : 'AlertTriangle'} size={14} className={ok ? 'text-emerald-300' : 'text-amber-300'} />
              <span className={ok ? 'text-slate-200' : 'text-amber-100'}>{label}</span>
              <span className="ms-auto text-[10px] font-bold text-slate-500">{ok ? 'موجود' : 'مفقود'}</span>
            </li>
          ))}
        </ul>
      )
    }
    case 'colors':
      return analysis.colors.length ? (
        <div className="flex flex-wrap gap-1.5">
          {analysis.colors.map((hex) => (
            <button key={hex} type="button" onClick={() => copyText(hex, pushToast, `نُسخ اللون ${hex}`)} className="flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2 py-1.5 text-[10.5px] font-mono text-slate-200 hover:bg-white/[0.07]" dir="ltr">
              <span className="h-3.5 w-3.5 rounded border border-white/20" style={{ background: hex }} /> {hex}
            </button>
          ))}
        </div>
      ) : <EmptyNote>لا ألوان HEX مكتشفة — جرّب ألوان CSS بصيغة rgb أيضًا إن وجدت.</EmptyNote>
    case 'readme': {
      const text = generateReadme(projectTitle, files)
      return (
        <div>
          <pre className={boostOut}>{text}</pre>
          <CopyRow text={text} pushToast={pushToast} downloadName="README.md" downloadMime="text/markdown;charset=utf-8" />
        </div>
      )
    }
    case 'manifest': {
      const text = buildManifest(projectTitle)
      return (
        <div>
          <pre className={boostOut} dir="ltr">{text}</pre>
          <CopyRow text={text} pushToast={pushToast} downloadName="manifest.webmanifest" downloadMime="application/json;charset=utf-8" />
        </div>
      )
    }
    case 'robots': {
      const text = buildRobotsTxt()
      return (
        <div>
          <pre className={boostOut} dir="ltr">{text}</pre>
          <CopyRow text={text} pushToast={pushToast} downloadName="robots.txt" />
        </div>
      )
    }
    case 'favicon': {
      const svg = buildFaviconSvg(projectTitle)
      return (
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-16 w-16 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]" dangerouslySetInnerHTML={{ __html: svg }} aria-label="معاينة الأيقونة" />
          <div>
            <p className="text-[11px] text-slate-400">أيقونة SVG مولّدة من الحرف الأول لاسم المشروع «{projectTitle || 'مشروع جديد'}».</p>
            <CopyRow text={svg} pushToast={pushToast} downloadName="favicon.svg" downloadMime="image/svg+xml;charset=utf-8" />
          </div>
        </div>
      )
    }
    case 'minify': {
      const before = new TextEncoder().encode(activeContent).length
      const after = new TextEncoder().encode(minified).length
      const saved = before > 0 ? Math.round(((before - after) / before) * 100) : 0
      return (
        <div>
          <p className="text-[11px] text-slate-400">الملف النشط: <span dir="ltr" className="text-slate-200">{activeName}</span> · توفير {saved}% ({fmtBytes(before)} ← {fmtBytes(after)})</p>
          <pre className={`${boostOut} mt-2`} dir="ltr">{minified || 'لا محتوى لضغطه.'}</pre>
          <CopyRow text={minified} pushToast={pushToast} label="نسخ المضغوط" />
        </div>
      )
    }
    case 'structure':
      return (
        <div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            <StatMini label="عناوين" value={structure.headings.length} />
            <StatMini label="أزرار" value={structure.buttons} />
            <StatMini label="روابط" value={structure.links} />
            <StatMini label="صور" value={structure.images} />
            <StatMini label="حقول" value={structure.inputs} />
            <StatMini label="أقسام" value={structure.sections} />
          </div>
          {structure.headings.length ? (
            <ul className="mt-2 space-y-1">
              {structure.headings.map((h, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300">
                  <span className="shrink-0 rounded bg-emerald-400/15 px-1.5 py-0.5 font-mono font-bold text-emerald-200" dir="ltr">h{h.level}</span>
                  <span className="truncate">{h.text}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2"><EmptyNote>لا عناوين h1-h3 في المشروع.</EmptyNote></p>}
        </div>
      )
    case 'broken':
      return analysis.brokenInternal.length ? (
        <ul className="space-y-1">
          {analysis.brokenInternal.map((u, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg border border-amber-300/25 bg-amber-400/[0.07] px-2.5 py-1.5 text-[11px] text-amber-100">
              <Icon name="AlertTriangle" size={13} className="shrink-0" />
              <span dir="ltr" className="truncate">{u}</span>
              <span className="shrink-0 text-[9.5px] text-slate-400">غير موجود في ملفات المشروع</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-[11px] text-emerald-300">كل الروابط الداخلية تشير لملفات موجودة.</p>
    case 'complexity': {
      const joined = (files || []).map((f) => String(f.content || '')).join('\n')
      const avgLine = analysis.totalLines ? Math.round(joined.length / analysis.totalLines) : 0
      const longest = analysis.perFile.slice().sort((a, b) => b.lines - a.lines)[0]
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatMini label="دوال وأسهم دالة" value={analysis.functionCount} />
          <StatMini label="متوسط طول السطر" value={`${avgLine} حرفًا`} />
          <StatMini label="أسطر إجمالية" value={analysis.totalLines} />
          <StatMini label="أطول ملف" value={longest ? longest.name : '—'} hint={longest ? `${longest.lines} سطرًا` : ''} />
        </div>
      )
    }
    case 'deployinfo': {
      const text = buildDeployInfo(projectTitle, files)
      return (
        <div>
          <p className="text-[11px] text-slate-400">ملف معلومات نشر يصف المشروع وملفاته — مفيد لإرفاقه مع حزمة النشر.</p>
          <pre className={`${boostOut} mt-2`} dir="ltr">{text}</pre>
          <CopyRow text={text} pushToast={pushToast} downloadName="deploy-info.json" downloadMime="application/json;charset=utf-8" />
        </div>
      )
    }
    case 'templates':
      return (
        <div>
          <p className="text-[11px] text-slate-400">تطبيقات كاملة جاهزة للتشغيل فورًا — التطبيق يستبدل ملفات المشروع الحالي (احفظ نسخة من اللقطات أولًا إن لزم).</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {BUILDER_TEMPLATES.map((t) => (
              <div key={t.id} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-white"><Icon name={t.icon} size={14} className="text-emerald-300" /> {t.label}</p>
                <p className="mt-0.5 text-[10.5px] text-slate-400">{t.desc}</p>
                <button type="button" className={`${boostPrimary} mt-2`} onClick={() => { if (!onApplyFiles) { pushToast('افتح مشروعًا من مساحة العمل أولًا', 'warn'); return } onApplyFiles(t.files(), t.label) }}>تطبيق القالب كاملًا</button>
              </div>
            ))}
          </div>
        </div>
      )
    case 'design': {
      const tokens = generateDesignTokens(paletteId)
      const pal = tokens.palette
      const applyTokens = () => {
        if (!onApplyFiles) { pushToast('افتح مشروعًا من مساحة العمل أولًا', 'warn'); return }
        let next = (files || []).filter((f) => f.name !== 'design-tokens.css')
        next = [...next, { name: 'design-tokens.css', content: tokens.css }]
        if (next.some((f) => f.name === 'index.html')) {
          next = next.map((f) => (f.name === 'index.html' && !f.content.includes('design-tokens.css') ? { ...f, content: f.content.replace(/<head([^>]*)>/i, '<head$1><link rel="stylesheet" href="design-tokens.css">') } : f))
        }
        onApplyFiles(next, `نظام التصميم: ${pal.label}`)
      }
      return (
        <div>
          <div className="flex flex-wrap gap-1.5">
            {DESIGN_PALETTES.map((p) => (
              <button key={p.id} type="button" onClick={() => setPaletteId(p.id)} aria-pressed={paletteId === p.id} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${paletteId === p.id ? 'border-emerald-400/50 bg-emerald-500/[0.16] text-emerald-100' : 'border-white/[0.08] text-slate-300 hover:bg-white/[0.05]'}`}>
                <span className="h-3.5 w-3.5 rounded" style={{ background: `linear-gradient(135deg, ${p.primary}, ${p.accent})` }} /> {p.label}
              </button>
            ))}
          </div>
          <pre className={`${boostOut} mt-2`} dir="ltr">{tokens.css}</pre>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={boostPrimary} onClick={applyTokens}><Icon name="Check" size={12} /> تطبيق على المشروع</button>
            <button type="button" className={boostBtn} onClick={() => downloadTextFile('design-tokens.css', tokens.css)}><Icon name="Download" size={12} /> تنزيل CSS</button>
            <button type="button" className={boostBtn} onClick={() => copyText(tokens.tailwind, pushToast)}><Icon name="Copy" size={12} /> نسخ ألوان Tailwind</button>
          </div>
        </div>
      )
    }
    case 'scores': {
      if (!files?.length) return <EmptyNote>لا ملفات بعد — ولّد مشروعًا أولًا لحساب درجاته.</EmptyNote>
      const s = computeProjectScores(analysis)
      const rows = [['SEO والظهور', s.seo], ['إمكانية الوصول', s.a11y], ['الأمان', s.security], ['الأداء (الحجم)', s.perf]]
      return (
        <div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {rows.map(([label, v]) => <StatMini key={label} label={label} value={`${v}/100`} />)}
            <StatMini label="الدرجة الكلية" value={`${s.overall}/100`} hint={s.overall >= 80 ? 'ممتازة' : s.overall >= 55 ? 'جيدة' : 'تحتاج تحسينًا'} />
          </div>
          <div className="mt-2 space-y-1.5">
            {rows.map(([label, v]) => (
              <div key={label}>
                <div className="mb-0.5 flex justify-between text-[10px] text-slate-400"><span>{label}</span><span dir="ltr">{v}</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-emerald-400" style={{ width: `${v}%` }} /></div>
              </div>
            ))}
          </div>
        </div>
      )
    }
    case 'bestmodel': {
      if (!bestModel) return <EmptyNote>لا نماذج Ollama مقروءة الآن — شغّل Ollama على جهازك (مجاني تمامًا بلا مفاتيح) ثم افتح هذه الأداة. النماذج المحلية تعمل على جهازك دون أي رسوم أو مفاتيح API.</EmptyNote>
      const isCurrent = currentModel === bestModel.name
      return (
        <div className="rounded-xl border border-emerald-300/20 bg-emerald-400/[0.06] p-3">
          <p className="text-[12.5px] font-extrabold text-white" dir="ltr">{bestModel.name}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">{bestModel.reason} · حجم تقديري {bestModel.estGB}GB · {bestModel.fits ? 'ضمن ذاكرة جهازك بالراحة' : 'أكبر من المريح لذاكرة جهازك — قد يبطئ التوليد'}</p>
          {isCurrent ? <p className="mt-1.5 text-[11px] font-bold text-emerald-300">هذا هو النموذج المستخدم حاليًا في الاستوديو ✓</p> : (
            <button type="button" className={`${boostPrimary} mt-2`} onClick={() => onApplyModel?.(bestModel.name)}><Icon name="Cpu" size={13} /> اجعله نموذج الاستوديو المحلي (مجاني بلا مفاتيح)</button>
          )}
          <p className="mt-1.5 text-[10px] text-slate-500">يعمل محليًا على Ollama في جهازك دون أي مفتاح API.</p>
        </div>
      )
    }
    case 'appicon': {
      const pal = DESIGN_PALETTES.find((p) => p.id === iconPaletteId) || DESIGN_PALETTES[0]
      return (
        <div className="flex flex-wrap items-start gap-3">
          <canvas ref={iconCanvasRef} width={512} height={512} className="h-28 w-28 rounded-[22%] border border-white/10 bg-white/[0.03]" aria-label="معاينة أيقونة التطبيق" />
          <div className="min-w-[180px] flex-1 space-y-2">
            <div>
              <label className={boostLabel} htmlFor="appicon-letter">حرف/رمز الأيقونة</label>
              <input id="appicon-letter" value={iconLetter} onChange={(e) => setIconLetter(e.target.value.slice(0, 2))} className={boostField} dir="ltr" />
            </div>
            <div>
              <label className={boostLabel} htmlFor="appicon-pal">تدرّج الألوان</label>
              <select id="appicon-pal" value={iconPaletteId} onChange={(e) => setIconPaletteId(e.target.value)} className={boostField}>
                {DESIGN_PALETTES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
            <button type="button" className={boostPrimary} onClick={() => {
              const cv = iconCanvasRef.current
              if (!cv) return
              cv.toBlob((b) => { if (!b) return; const url = URL.createObjectURL(b); const a = document.createElement('a'); a.href = url; a.download = 'app-icon-512.png'; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 3000) }, 'image/png')
              pushToast('نُزّلت أيقونة 512×512 PNG', 'ok')
            }}><Icon name="Download" size={13} /> تنزيل PNG ‏512×512</button>
            <p className="text-[10px] text-slate-500">الأسلوب: {pal.label} — صالحة كأيقونة تطبيق/PWA بعد التصغير.</p>
          </div>
        </div>
      )
    }
    default:
      return null
  }
}

export function BuilderBoosters({ files = [], activeFile = '', projectTitle = '', onApplyFiles }) {
  const { pushToast, ollama, settings, setSettings } = useApp()
  const [active, setActive] = useState('analyze')
  const bestModel = useMemo(
    () => pickBuilderModel(ollama?.models || [], (typeof navigator !== 'undefined' && navigator.deviceMemory) || 32),
    [ollama],
  )
  return (
    <div className="mx-3 mt-1 shrink-0 md:mx-4">
      <BoosterShell id="builder" title="أدوات تحليل المشروع ونشره" icon="LayoutTemplate">
        <ToolTabs tools={BUILDER_TOOLS} active={active} onChange={setActive} />
        <BuilderTool
          active={active}
          files={files}
          activeFile={activeFile}
          projectTitle={projectTitle}
          pushToast={pushToast}
          onApplyFiles={onApplyFiles}
          bestModel={bestModel}
          currentModel={settings.localModel}
          onApplyModel={(name) => { setSettings({ provider: 'local', localModel: name }); pushToast(`فُعّل النموذج المحلي الأقوى: ${name}`, 'ok') }}
        />
      </BoosterShell>
    </div>
  )
}

/* ================= التعليم: 15 ميزة ================= */

const EDU_TOOLS = [
  { id: 'vocab', label: 'مستخرج المفردات', icon: 'BookOpen' },
  { id: 'summary', label: 'تلخيص مستخرج', icon: 'Sparkles' },
  { id: 'readability', label: 'مقروئية النص', icon: 'Gauge' },
  { id: 'questions', label: 'أسئلة استيعاب', icon: 'MessageSquare' },
  { id: 'slides', label: 'نص إلى شرائح', icon: 'Presentation' },
  { id: 'concepts', label: 'تعريفات ومصطلحات', icon: 'Layers' },
  { id: 'compare', label: 'جدول مقارنة', icon: 'GitCompare' },
  { id: 'plan', label: 'خطة مذاكرة 7 أيام', icon: 'Calendar' },
  { id: 'timeline', label: 'خط زمني من النص', icon: 'History' },
  { id: 'truefalse', label: 'صح أم خطأ', icon: 'CheckCircle2' },
  { id: 'mathdrill', label: 'حساب ذهني', icon: 'Calculator' },
  { id: 'numbermem', label: 'ذاكرة أرقام', icon: 'Brain' },
  { id: 'order', label: 'ترتيب الجمل', icon: 'ListTree' },
  { id: 'studytimer', label: 'مؤقت مذاكرة وسجل', icon: 'Clock' },
  { id: 'clozeChecklist', label: 'قائمة مراجعة الدرس', icon: 'ClipboardCheck' },
]

const TEXT_TOOLS = new Set(['vocab', 'summary', 'readability', 'questions', 'slides', 'concepts', 'compare', 'timeline', 'truefalse'])

function MathDrill() {
  const [op, setOp] = useState('+')
  const [level, setLevel] = useState(1)
  const [question, setQuestion] = useState(null)
  const [answer, setAnswer] = useState('')
  const [score, setScore] = useState(0)
  const [streak, setStreak] = useState(0)
  const [feedback, setFeedback] = useState('')
  const gen = () => {
    const max = level === 1 ? 20 : level === 2 ? 60 : 12
    const a = level === 3 && op === '×' ? 3 + Math.floor(Math.random() * 9) : Math.floor(Math.random() * max) + 2
    let b = Math.floor(Math.random() * max) + 2
    if (level === 3 && op === '×') b = 3 + Math.floor(Math.random() * 9)
    let value
    if (op === '+') value = a + b
    else if (op === '−') { b = Math.max(2, b); value = Math.max(a, b) - Math.min(a, b); return setQuestion({ text: `${Math.max(a, b)} − ${Math.min(a, b)}`, value }) }
    else if (op === '×') value = a * b
    else { b = Math.max(2, Math.min(b, 12)); value = a * b; return setQuestion({ text: `${a * b} ÷ ${b}`, value: a }) }
    setQuestion({ text: `${a} ${op} ${b}`, value })
  }
  const check = () => {
    if (!question) return
    if (Number(answer) === question.value) {
      setScore((s) => s + 1)
      setStreak((s) => s + 1)
      setFeedback('صحيح — أحسنت!')
    } else {
      setStreak(0)
      setFeedback(`الإجابة الصحيحة: ${question.value}`)
    }
    setAnswer('')
    window.setTimeout(gen, 900)
  }
  useEffect(() => { gen() }, [op, level]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {['+', '−', '×', '÷'].map((o) => (
          <button key={o} type="button" className={op === o ? boostPrimary : boostBtn} onClick={() => setOp(o)}>{o}</button>
        ))}
        <span className="mx-1 h-5 w-px bg-white/10" />
        {[1, 2, 3].map((l) => (
          <button key={l} type="button" className={level === l ? boostPrimary : boostBtn} onClick={() => setLevel(l)}>مستوى {l}</button>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-center gap-3">
        <span className="text-[26px] font-black text-white tabular-nums" dir="ltr">{question?.text || '…'}</span>
        <span className="text-slate-500">=</span>
        <input value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') check() }} placeholder="؟" className="field w-24 rounded-xl px-3 py-2 text-center text-[16px] font-bold text-slate-100 outline-none" dir="ltr" aria-label="إجابتك" inputMode="numeric" />
        <button type="button" className={boostPrimary} onClick={check}>تحقق</button>
      </div>
      <p className="mt-2 text-center text-[11px] font-bold text-emerald-200" role="status">{feedback}</p>
      <p className="text-center text-[11px] text-slate-400">النقاط: <b className="text-white">{score}</b> · سلسلة صحيحة: <b className="text-white">{streak}</b></p>
      <div className="mt-2 text-center"><button type="button" className={boostBtn} onClick={gen}>سؤال جديد</button></div>
    </div>
  )
}

function NumberMemory() {
  const [length, setLength] = useState(5)
  const [secret, setSecret] = useState('')
  const [phase, setPhase] = useState('idle')
  const [guess, setGuess] = useState('')
  const [score, setScore] = useState(0)
  const [feedback, setFeedback] = useState('')
  const timerRef = useRef(null)
  const start = () => {
    const digits = Array.from({ length }, () => Math.floor(Math.random() * 10)).join('')
    setSecret(digits)
    setPhase('show')
    setGuess('')
    setFeedback('')
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setPhase('guess'), 3000)
  }
  useEffect(() => () => window.clearTimeout(timerRef.current), [])
  const check = () => {
    if (guess.replace(/\D/g, '') === secret) {
      setScore((s) => s + length)
      setFeedback(`صحيح! +${length} نقطة`)
    } else {
      setFeedback(`العدد كان: ${secret}`)
    }
    setPhase('idle')
  }
  return (
    <div className="text-center">
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {[4, 5, 7, 9].map((n) => (
          <button key={n} type="button" className={length === n ? boostPrimary : boostBtn} onClick={() => setLength(n)}>{n} خانات</button>
        ))}
        <button type="button" className={boostPrimary} onClick={start}>ابدأ (3 ثوانٍ)</button>
      </div>
      {phase === 'show' ? <p className="mt-4 text-[30px] font-black tracking-[0.3em] text-white" dir="ltr">{secret}</p> : null}
      {phase === 'guess' ? (
        <div className="mt-4 flex items-center justify-center gap-2">
          <input value={guess} onChange={(e) => setGuess(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') check() }} placeholder="اكتب العدد من ذاكرتك" className="field w-44 rounded-xl px-3 py-2 text-center text-[15px] font-bold text-slate-100 outline-none" dir="ltr" aria-label="العدد من الذاكرة" inputMode="numeric" />
          <button type="button" className={boostPrimary} onClick={check}>تحقق</button>
        </div>
      ) : null}
      {feedback ? <p className="mt-3 text-[12px] font-bold text-emerald-200" role="status">{feedback}</p> : null}
      <p className="mt-1 text-[11px] text-slate-400">نقاطك: <b className="text-white">{score}</b></p>
    </div>
  )
}

function SentenceOrder({ text }) {
  const [order, setOrder] = useState([])
  const [result, setResult] = useState('')
  const sentences = useMemo(() => splitSentences(text).filter((s) => s.length >= 18).slice(0, 6), [text])
  const shuffled = useMemo(() => {
    const arr = sentences.map((s, i) => ({ s, i }))
    for (let i = arr.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]] }
    return arr
  }, [sentences])
  useEffect(() => { setOrder([]); setResult('') }, [sentences])
  const correct = order.length === sentences.length && order.every((idx, pos) => idx === pos)
  const pick = (item) => {
    if (order.includes(item.i)) return
    const next = [...order, item.i]
    setOrder(next)
    if (next.length === sentences.length) setResult(next.every((v, p) => v === p) ? 'الترتيب صحيح تمامًا' : 'ليس بعد — أعد المحاولة')
  }
  if (sentences.length < 3) return <EmptyNote>الصق نصًا من 3 جمل على الأقل في الأعلى للعب لعبة الترتيب.</EmptyNote>
  return (
    <div>
      <p className="text-[11px] text-slate-400">رتّب الجمل كما وردت في النص الأصلي بالنقر عليها بالترتيب:</p>
      <div className="mt-2 space-y-1.5">
        {shuffled.map((item) => {
          const placedAt = order.indexOf(item.i)
          const placed = placedAt >= 0
          return (
            <button key={item.i} type="button" disabled={placed} onClick={() => pick(item)} className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-right text-[12px] transition ${placed ? 'border-emerald-400/30 bg-emerald-500/[0.08] text-slate-500' : 'border-white/[0.08] bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]'}`}>
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[10px] font-bold">{placed ? placedAt + 1 : '؟'}</span>
              <span className="min-w-0 flex-1">{item.s}</span>
            </button>
          )
        })}
      </div>
      {result ? <p className={`mt-2 text-center text-[12px] font-bold ${correct ? 'text-emerald-300' : 'text-amber-200'}`} role="status">{result}</p> : null}
      {order.length ? <div className="mt-2 text-center"><button type="button" className={boostBtn} onClick={() => { setOrder([]); setResult('') }}>إعادة</button></div> : null}
    </div>
  )
}

function StudyTimer({ pushToast }) {
  const presets = [10, 25, 45, 60]
  const [minutes, setMinutes] = useState(25)
  const [remaining, setRemaining] = useState(1500)
  const [running, setRunning] = useState(false)
  const [sessions, setSessions] = useStoredState('aios_study_sessions_v1', [])
  useEffect(() => {
    if (!running) return undefined
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          setRunning(false)
          setSessions((prev) => [{ id: `s_${Date.now()}`, minutes, at: new Date().toLocaleString('ar') }, ...prev].slice(0, 20))
          pushToast(`أُكملت جلسة مذاكرة ${minutes} دقيقة — سُجلت في السجل`, 'ok')
          return 0
        }
        return r - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [running, minutes, pushToast, setSessions])
  const totalMinutes = sessions.reduce((a, s) => a + (s.minutes || 0), 0)
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button key={p} type="button" className={minutes === p && !running ? boostPrimary : boostBtn} onClick={() => { setMinutes(p); setRemaining(p * 60); setRunning(false) }}>{p} دقيقة</button>
        ))}
        <button type="button" className={boostPrimary} disabled={remaining === 0} onClick={() => setRunning((v) => !v)}>{running ? 'إيقاف مؤقت' : 'بدء الجلسة'}</button>
        <button type="button" className={boostBtn} onClick={() => { setRunning(false); setRemaining(minutes * 60) }}>تصفير</button>
      </div>
      <p className="mt-2 text-center text-[28px] font-black tabular-nums text-white" dir="ltr">{String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}</p>
      <p className="text-center text-[11px] text-slate-400">مجموع جلساتك المسجلة: <b className="text-emerald-200">{totalMinutes} دقيقة</b> في {sessions.length} جلسة</p>
      {sessions.length ? (
        <ul className="mx-auto mt-2 max-w-sm space-y-1">
          {sessions.slice(0, 5).map((s) => (
            <li key={s.id} className="flex justify-between rounded-lg bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300"><span>{s.at}</span><span className="font-bold text-emerald-200">{s.minutes} دقيقة</span></li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function ReviewChecklist({ pushToast }) {
  const [checks, setChecks] = useStoredState('aios_edu_review_v1', {})
  const items = [
    'أستطيع شرح الفكرة الرئيسية بكلماتي',
    'دوّنت المصطلحات وتعريفاتها',
    'حللت مثالًا واحدًا على الأقل بنفسي',
    'أجبت عن أسئلة الاستيعاب دون غش',
    'حددت النقاط التي ما زلت أخطئ فيها',
    'جدولت مراجعة قادمة بعد يوم و3 أيام',
  ]
  const done = items.filter((it) => checks[it]).length
  return (
    <div>
      <div className="mb-2 h-2 overflow-hidden rounded-full bg-white/[0.07]">
        <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
      </div>
      <ul className="space-y-1.5">
        {items.map((it) => (
          <li key={it} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[12px]">
            <input type="checkbox" checked={Boolean(checks[it])} onChange={(e) => setChecks((p) => ({ ...p, [it]: e.target.checked }))} className="h-4 w-4 shrink-0 accent-emerald-400" aria-label={it} />
            <span className={checks[it] ? 'text-slate-500 line-through' : 'text-slate-200'}>{it}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-slate-400" role="status">{done} من {items.length} مكتملة{done === items.length ? ' — الدرس جاهز للانتقال للتالي' : ''}</p>
      {done === items.length ? <button type="button" className={`${boostBtn} mt-1`} onClick={() => { setChecks({}); pushToast('بدأت قائمة مراجعة جديدة', 'ok') }}>تصفير القائمة</button> : null}
    </div>
  )
}

function EduTextTool({ active, text, pushToast }) {
  const [summaryCount, setSummaryCount] = useState(5)
  const [revealed, setRevealed] = useState({})
  const [compareSplit, setCompareSplit] = useState('---')
  const out = useMemo(() => {
    if (!text.trim()) return ''
    switch (active) {
      case 'vocab': {
        const words = frequentWords(text, 25)
        return words.length ? words.map((w, i) => `${i + 1}. ${w.word} — تكررت ${w.count} مرة`).join('\n') : 'لا مفردات واضحة.'
      }
      case 'summary':
        return extractiveSummary(text, summaryCount) || 'النص قصير جدًا للتلخيص.'
      case 'readability': {
        const r = readabilityEstimate(text)
        return `الجمل: ${r.sentences}\nالكلمات: ${r.words}\nمتوسط كلمات الجملة: ${r.avgSentenceWords}\nمتوسط طول الكلمة: ${r.avgWordLength} أحرف\nالتقييم: ${r.level}`
      }
      case 'questions':
        return comprehensionQuestions(text, 6).map((q, i) => `${i + 1}. ${q}`).join('\n') || 'أضف نصًا أطول لتوليد أسئلة.'
      case 'slides': {
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
        const titles = lines.filter((l) => l.length <= 60).slice(0, 6)
        const paras = splitSentences(text).slice(0, 6)
        const useLines = titles.length >= 2
        const items = useLines ? titles : paras
        return items.map((t, i) => `الشريحة ${i + 1}: ${t}`).join('\n') || 'لا عناوين مناسبة.'
      }
      case 'concepts': {
        const defs = definitionsFromText(text)
        const terms = frequentWords(text, 12).map((f) => f.word)
        const defPart = defs.length ? defs.map((d) => `${d.term}: ${d.definition}`).join('\n') : ''
        const termPart = terms.length ? `أهم المصطلحات المتكررة:\n${terms.map((t, i) => `${i + 1}. ${t}`).join('\n')}` : ''
        return [defPart, termPart].filter(Boolean).join('\n\n') || 'لم تُكتشف تعريفات بصيغة (المصطلح: التعريف).'
      }
      case 'timeline': {
        const events = timelineFromText(text)
        return events.length ? events.map((e) => `${e.year} — ${e.text}`).join('\n') : 'لم تُكتشف سنوات واضحة في النص (مثال: 1969).'
      }
      case 'truefalse': {
        const items = trueFalseFromText(text, 6)
        return items.map((it, i) => `${i + 1}. ${it.statement}`).join('\n') || 'النص قصير — أضف جملًا أطول.'
      }
      case 'compare': {
        const sep = compareSplit || '---'
        const parts = text.split(sep)
        if (parts.length < 2) return `أضف فاصل «${sep}» بين المفهومين في النص بالأعلى.`
        const side = (label, chunk) => {
          const head = chunk.trim().split('\n')[0]?.trim() || label
          const bullets = extractiveSummary(chunk, 4).split(/(?<=[.!؟])\s+/).filter(Boolean).map((s) => `- ${s.trim()}`)
          return `## ${label}: ${head}\n${bullets.join('\n')}`
        }
        return `${side('المفهوم الأول', parts[0])}\n\n${side('المفهوم الثاني', parts.slice(1).join(sep))}`
      }
      default:
        return ''
    }
  }, [active, text, summaryCount, compareSplit])

  if (!text.trim()) return <EmptyNote>الصق نص الدرس في الحقل بالأعلى أولًا.</EmptyNote>
  return (
    <div>
      {active === 'summary' ? (
        <div className="mb-2 flex items-center gap-2">
          <label className="text-[11px] font-bold text-slate-400" htmlFor="edu-summary-count">جمل الملخص</label>
          <select id="edu-summary-count" value={summaryCount} onChange={(e) => setSummaryCount(Number(e.target.value))} className="field rounded-lg px-2 py-1 text-[11px] text-slate-100">
            <option value={3}>3</option><option value={5}>5</option><option value={8}>8</option>
          </select>
        </div>
      ) : null}
      {active === 'compare' ? (
        <div className="mb-2 flex items-center gap-2">
          <label className="text-[11px] font-bold text-slate-400" htmlFor="edu-compare-sep">فاصل المفهومين</label>
          <input id="edu-compare-sep" value={compareSplit} onChange={(e) => setCompareSplit(e.target.value)} className="field w-24 rounded-lg px-2 py-1 text-[11px] text-slate-100" dir="ltr" />
        </div>
      ) : null}
      {active === 'truefalse' ? (
        <ul className="space-y-1.5">
          {trueFalseFromText(text, 6).map((it, i) => (
            <li key={i} className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-2 text-[12px] text-slate-200">
              <span className="font-bold text-slate-300">{i + 1}. </span>{it.statement}
              <button type="button" className={`${boostBtn} ms-2`} onClick={() => setRevealed((p) => ({ ...p, [i]: !p[i] }))}>{revealed[i] ? 'إخفاء' : 'صح أم خطأ؟ (تحقق من النص)'}</button>
              {revealed[i] ? <span className="block text-[10.5px] text-slate-500">قارن هذه الجملة بالنص الأصلي بالأعلى للحكم.</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className={boostOut}>{out}</p>
          <CopyRow text={out} pushToast={pushToast} />
        </>
      )}
    </div>
  )
}

const EDU_SAMPLE = 'التمثيل الضوئي هو العملية التي تحوّل بها النباتات ضوء الشمس والماء وثاني أكسيد الكربون إلى سكر وأكسجين. تحدث هذه العملية في البلاستيدات الخضراء داخل الخلية النباتية. العامل الأول في نجاح التمثيل الضوئي هو توفر الضوء الكافي. العامل الثاني هو الماء الذي يمتصه الجذر من التربة. ناتج الأكسجين ينطلق إلى الهواء وتستفيد منه الكائنات الحية في التنفس. بدون التمثيل الضوئي لما وُجد الأكسجين ولما عاشت النباتات.'

export function EducationBoosters() {
  const { pushToast } = useApp()
  const [active, setActive] = useState('vocab')
  const [text, setText] = useStoredState('aios_edu_boost_text_v1', EDU_SAMPLE)
  const [planTopic, setPlanTopic] = useState('')
  const plan = useMemo(() => studyPlanDays(planTopic || 'الموضوع'), [planTopic])
  const planText = plan.map((d) => `اليوم ${d.day} — ${d.title}:\n${d.tasks.map((t) => `- ${t}`).join('\n')}`).join('\n\n')

  return (
    <BoosterShell id="education" title="أدوات مذاكرة ذكية من نصك" icon="GraduationCap">
      <ToolTabs tools={EDU_TOOLS} active={active} onChange={setActive} />
      {TEXT_TOOLS.has(active) ? (
        <>
          <label className={boostLabel} htmlFor="edu-boost-text">نص الدرس (يُحفظ على جهازك)</label>
          <textarea id="edu-boost-text" value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="الصق نص الدرس هنا…" className={`${boostField} resize-y`} />
          <p className="mb-2 mt-1 text-[10px] text-slate-500">{text.trim().split(/\s+/).filter(Boolean).length} كلمة</p>
        </>
      ) : null}
      {active === 'plan' ? (
        <div>
          <label className={boostLabel} htmlFor="edu-plan-topic">موضوع الخطة</label>
          <input id="edu-plan-topic" value={planTopic} onChange={(e) => setPlanTopic(e.target.value)} placeholder="مثال: الكسور، الجغرافيا، الإنجليزية…" className={boostField} />
          <pre className={`${boostOut} mt-2`}>{planText}</pre>
          <CopyRow text={planText} pushToast={pushToast} downloadName="study-plan.md" downloadMime="text/markdown;charset=utf-8" />
        </div>
      ) : null}
      {TEXT_TOOLS.has(active) ? <EduTextTool active={active} text={text} pushToast={pushToast} /> : null}
      {active === 'mathdrill' ? <MathDrill /> : null}
      {active === 'numbermem' ? <NumberMemory /> : null}
      {active === 'order' ? <SentenceOrder text={text} /> : null}
      {active === 'studytimer' ? <StudyTimer pushToast={pushToast} /> : null}
      {active === 'clozeChecklist' ? <ReviewChecklist pushToast={pushToast} /> : null}
    </BoosterShell>
  )
}
