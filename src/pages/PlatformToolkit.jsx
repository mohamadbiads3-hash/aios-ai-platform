import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import { saveTextFile } from '../fileExport'
import {
  analyzeText, transformText, generatePassword, createUuids, formatJson,
  encodeBase64, decodeBase64, parseUrlTool, csvToJson, jsonToCsv,
  regexTest, diffLines, parseColor, rgbToHex, rgbToHsl, hslToRgb,
  contrastRatio, UNIT_CATEGORIES, convertUnits, loanCalculator,
  investmentCalculator, dateDifference, ageOn, addToDate, generateLorem,
  markdownToHtml, quantizeColors, pickRandomItems, shuffleList,
  toRoman, fromRoman, morseEncode, morseDecode, caesarCipher, convertBase,
  bmiCalculator, percentageCalc, splitBill, generatePassphrase,
  base32Encode, base32Decode, jsonPathGet, csvColumnStats, generateFakeRows, formatCountdown,
} from '../lib/toolkit'

const inputCls = 'field w-full rounded-xl px-3 py-2 text-[12px] text-slate-100 outline-none'
const textareaCls = `${inputCls} resize-y leading-relaxed`
const primaryCls = 'btn-primary text-white rounded-xl px-3 py-2 text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40'
const ghostCls = 'rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11.5px] font-bold text-slate-200 inline-flex items-center justify-center gap-1.5 hover:bg-white/[0.07] disabled:opacity-40'

async function copyText(text, pushToast, message = 'نُسخ إلى الحافظة') {
  try {
    await navigator.clipboard.writeText(String(text || ''))
    pushToast(message, 'ok')
  } catch {
    pushToast('تعذّر النسخ من المتصفح', 'error')
  }
}

function CopyButton({ text, pushToast, label = 'نسخ' }) {
  return (
    <button type="button" onClick={() => copyText(text, pushToast)} disabled={!text} className={ghostCls}>
      <Icon name="Copy" size={12} /> {label}
    </button>
  )
}

function DownloadButton({ text, filename, pushToast, label = 'تنزيل' }) {
  return (
    <button
      type="button"
      disabled={!text}
      onClick={async () => {
        try { await saveTextFile(text, filename, 'text/plain;charset=utf-8'); pushToast('نُزّل الملف', 'ok') }
        catch { pushToast('تعذّر التنزيل', 'error') }
      }}
      className={ghostCls}
    >
      <Icon name="Download" size={12} /> {label}
    </button>
  )
}

function ToolShell({ icon, title, desc, children }) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 anim-fade" aria-label={title}>
      <div className="flex items-start gap-2.5 mb-3">
        <span className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-400/20 flex items-center justify-center shrink-0">
          <Icon name={icon} size={16} className="text-indigo-200" />
        </span>
        <div>
          <h2 className="text-[14px] font-extrabold text-white">{title}</h2>
          <p className="text-[10.5px] text-slate-400 leading-relaxed mt-0.5">{desc}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5">
      <p className="text-[9px] font-bold text-slate-500">{label}</p>
      <p className="text-[15px] font-extrabold text-slate-100 mt-1 leading-none" dir="auto">{value}</p>
      {hint ? <p className="text-[9px] text-slate-500 mt-1">{hint}</p> : null}
    </div>
  )
}

function ErrorNote({ error }) {
  if (!error) return null
  return <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-500/[0.09] px-3 py-2 text-[11px] font-bold text-rose-100">{error}</p>
}

function TextStatsTool({ pushToast }) {
  const [text, setText] = useState('التعلم الفعال يبدأ بخطوة صغيرة واضحة ثم مراجعة منتظمة. كلما ربطت المعلومة الجديدة بما تعرفه ستصبح أسرع في التذكر والاستخدام.')
  const [wpm, setWpm] = useState(200)
  const stats = useMemo(() => analyzeText(text, { wordsPerMinute: wpm }), [text, wpm])
  return (
    <ToolShell icon="BarChart3" title="محلل النص ووقت القراءة" desc="عدد الكلمات والحروف والجمل والفقرات، متوسط طول الجملة، زمن القراءة والكلام، وأكثر الكلمات تكراراً — كل ذلك محلياً.">
      <label className="block text-[10px] font-bold text-slate-400 mb-1" htmlFor="toolkit-text">النص</label>
      <textarea id="toolkit-text" value={text} onChange={(e) => setText(e.target.value)} rows={7} className={textareaCls} placeholder="الصق أي نص هنا…" />
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <label className="text-[10.5px] text-slate-400">سرعة القراءة (كلمة/دقيقة)</label>
        <select value={wpm} onChange={(e) => setWpm(Number(e.target.value))} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="سرعة القراءة">
          {[120, 160, 200, 240, 300].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <span className="ms-auto flex gap-1.5"><CopyButton text={text} pushToast={pushToast} /><DownloadButton text={text} filename="toolkit-text.txt" pushToast={pushToast} /></span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 mt-3">
        <Stat label="كلمات" value={stats.words} />
        <Stat label="حروف" value={stats.characters} hint={`${stats.charactersNoSpaces} بلا مسافات`} />
        <Stat label="جمل" value={stats.sentences} hint={`متوسط ${stats.averageSentenceWords} كلمة/جملة`} />
        <Stat label="فقرات / أسطر" value={`${stats.paragraphs} / ${stats.lines}`} />
        <Stat label="وقت القراءة" value={`${stats.readingMinutes} دقيقة`} hint={`عند ${wpm} كلمة/دقيقة`} />
        <Stat label="وقت الكلام" value={`${stats.speakingMinutes} دقيقة`} hint="≈130 كلمة/دقيقة" />
        <Stat label="كلمات فريدة" value={stats.uniqueWords} />
        <Stat label="أطول سطر تقريباً" value={text.split('\n').reduce((max, l) => Math.max(max, l.length), 0)} hint="حرف" />
      </div>
      {!!stats.topWords.length && (
        <div className="mt-3">
          <p className="text-[10px] font-bold text-slate-400 mb-1.5">الأكثر تكراراً</p>
          <div className="flex flex-wrap gap-1.5">
            {stats.topWords.map((item) => <span key={item.word} className="rounded-full border border-indigo-300/20 bg-indigo-500/10 px-2 py-1 text-[10px] font-bold text-indigo-100">{item.word} · {item.count}</span>)}
          </div>
        </div>
      )}
    </ToolShell>
  )
}

const TRANSFORM_ACTIONS = [
  ['upper', 'كبير UPPER'], ['lower', 'صغير lower'], ['title', 'عنوان Title'], ['sentence', 'بداية جملة'],
  ['snake', 'snake_case'], ['kebab', 'kebab-case'], ['camel', 'camelCase'], ['pascal', 'PascalCase'], ['slug', 'Slug للرابط'],
  ['trimLines', 'قصّ مسافات الأسطر'], ['uniqueLines', 'أسطر فريدة'], ['sortLines', 'ترتيب الأسطر'], ['reverseLines', 'عكس الأسطر'],
]

function TextTransformTool({ pushToast }) {
  const [text, setText] = useState('AIOS Platform Toolkit\nAIOS Platform Toolkit\n  مرحبا بالعالم  ')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const apply = (mode) => {
    try { setOutput(transformText(text, mode)); setError('') }
    catch (e) { setOutput(''); setError(e?.message || 'تعذّر التحويل') }
  }
  return (
    <ToolShell icon="Type" title="محوّل النص والحالة والروابط" desc="تحويلات فورية للحروف والتنسيق وslug الروابط وتنظيف الأسطر وإزالة التكرار والترتيب.">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className={textareaCls} aria-label="نص الإدخال" />
      <div className="flex flex-wrap gap-1.5 mt-3">
        {TRANSFORM_ACTIONS.map(([mode, label]) => (
          <button key={mode} type="button" onClick={() => apply(mode)} className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[10.5px] font-bold text-slate-200 hover:bg-white/[0.08]">{label}</button>
        ))}
      </div>
      <ErrorNote error={error} />
      {!!output && (
        <>
          <pre dir="auto" className="mt-3 max-h-64 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-slate-200">{output}</pre>
          <div className="flex gap-1.5 mt-2"><CopyButton text={output} pushToast={pushToast} /><DownloadButton text={output} filename="transformed-text.txt" pushToast={pushToast} /></div>
        </>
      )}
    </ToolShell>
  )
}

function PasswordTool({ pushToast }) {
  const [length, setLength] = useState(16)
  const [options, setOptions] = useState({ uppercase: true, lowercase: true, digits: true, symbols: true, avoidAmbiguous: false })
  const [result, setResult] = useState(() => generatePassword())
  const [error, setError] = useState('')
  const generate = () => {
    try { setResult(generatePassword({ length, ...options })); setError('') }
    catch (e) { setError(e?.message || 'تعذّر التوليد'); setResult(null) }
  }
  const toggle = (key) => setOptions((prev) => ({ ...prev, [key]: !prev[key] }))
  return (
    <ToolShell icon="Key" title="مولّد كلمات مرور آمن" desc="توليد محلي عشوائي قوي مع قياس الإنتروبيا. لا يُرسل ولا يُحفظ أي شيء — انسخه فوراً إلى مدير كلمات مرور.">
      <div className="grid sm:grid-cols-[1fr_220px] gap-3">
        <div>
          <label className="text-[10px] font-bold text-slate-400" htmlFor="toolkit-password-length">الطول: {length}</label>
          <input id="toolkit-password-length" type="range" min="4" max="64" value={length} onChange={(e) => setLength(Number(e.target.value))} className="w-full accent-indigo-400" />
          <div className="grid grid-cols-2 gap-1.5 mt-2">
            {[['uppercase', 'حروف كبيرة A-Z'], ['lowercase', 'حروف صغيرة a-z'], ['digits', 'أرقام 0-9'], ['symbols', 'رموز !@#'], ['avoidAmbiguous', 'تجنّب الملتبس Il1O0']].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 rounded-lg border border-white/[0.07] px-2 py-1.5 text-[10.5px] text-slate-300">
                <input type="checkbox" checked={options[key]} onChange={() => toggle(key)} className="accent-indigo-400" /> {label}
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <button type="button" onClick={generate} className={`${primaryCls} w-full`}><Icon name="Key" size={13} /> توليد جديد</button>
          {result ? <Stat label="القوة التقديرية" value={result.strength} hint={`${result.entropyBits} بت إنتروبيا · فضاء ${result.poolSize} رمز`} /> : null}
        </div>
      </div>
      <ErrorNote error={error} />
      {result ? (
        <>
          <input value={result.password} readOnly dir="ltr" className={`${inputCls} mt-3 text-left font-mono`} aria-label="كلمة المرور المولدة" onFocus={(e) => e.target.select()} />
          <div className="flex gap-1.5 mt-2"><CopyButton text={result.password} pushToast={pushToast} label="نسخ كلمة المرور" /></div>
        </>
      ) : null}
    </ToolShell>
  )
}

function UuidTool({ pushToast }) {
  const [count, setCount] = useState(5)
  const [ids, setIds] = useState(() => createUuids(5))
  const text = ids.join('\n')
  return (
    <ToolShell icon="Braces" title="مولّد UUID" desc="معرّفات فريدة v4 صالحة للنسخ أو التنزيل كملف نصي، تُولّد على جهازك دون خادم.">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[10.5px] text-slate-400">العدد</label>
        <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="عدد المعرفات">
          {[1, 5, 10, 25, 50, 100].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <button type="button" onClick={() => setIds(createUuids(count))} className={primaryCls}><Icon name="RefreshCw" size={12} /> توليد</button>
        <span className="ms-auto flex gap-1.5"><CopyButton text={text} pushToast={pushToast} /><DownloadButton text={text} filename="uuids.txt" pushToast={pushToast} /></span>
      </div>
      <pre dir="ltr" className="mt-3 max-h-72 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 text-left whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-slate-200">{text}</pre>
    </ToolShell>
  )
}

function HashTool({ pushToast }) {
  const [text, setText] = useState('AIOS')
  const [algorithm, setAlgorithm] = useState('SHA-256')
  const [digest, setDigest] = useState('')
  const [error, setError] = useState('')
  const run = async () => {
    try {
      const bytes = await crypto.subtle.digest(algorithm, new TextEncoder().encode(text))
      setDigest([...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join(''))
      setError('')
    } catch {
      setDigest(''); setError('تعذّر حساب البصمة في هذا المتصفح — يلزم بيئة آمنة (HTTPS أو localhost)')
    }
  }
  return (
    <ToolShell icon="ShieldCheck" title="بصمة SHA النصوص والملفات النصية" desc="حساب SHA-256/384/512 محلياً عبر Web Crypto لأي نص، مفيد للتحقق من سلامة المحتوى المنسوخ.">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} className={textareaCls} aria-label="النص المراد بصمه" />
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <select value={algorithm} onChange={(e) => setAlgorithm(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="خوارزمية البصمة">
          {['SHA-256', 'SHA-384', 'SHA-512'].map((v) => <option key={v}>{v}</option>)}
        </select>
        <button type="button" onClick={run} className={primaryCls}><Icon name="ShieldCheck" size={12} /> احسب بصمة {algorithm}</button>
        <span className="text-[10px] text-slate-500">{new TextEncoder().encode(text).length} بايت UTF-8</span>
      </div>
      <ErrorNote error={error} />
      {digest ? <>
        <pre dir="ltr" className="mt-3 rounded-xl border border-white/[0.07] bg-black/25 p-3 text-left whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-emerald-100">{digest}</pre>
        <div className="mt-2"><CopyButton text={digest} pushToast={pushToast} /></div>
      </> : null}
    </ToolShell>
  )
}

function Base64Tool({ pushToast }) {
  const [text, setText] = useState('مرحبا AIOS')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const run = (mode) => {
    try { setOutput(mode === 'encode' ? encodeBase64(text) : decodeBase64(text)); setError('') }
    catch { setOutput(''); setError(mode === 'decode' ? 'Base64 غير صالح أو ليس UTF-8 صالحاً' : 'تعذّر التشفير') }
  }
  return (
    <ToolShell icon="Code2" title="ترميز Base64 (UTF-8)" desc="تشفير وفك تشفير آمن للنصوص العربية والإنجليزية والإيموجي دون كسر الترميز.">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className={textareaCls} aria-label="نص Base64" />
      <div className="flex flex-wrap gap-1.5 mt-2">
        <button type="button" onClick={() => run('encode')} className={primaryCls}>نص ← Base64</button>
        <button type="button" onClick={() => run('decode')} className={ghostCls}>Base64 ← نص</button>
      </div>
      <ErrorNote error={error} />
      {!!output && <>
        <pre dir="auto" className="mt-3 max-h-56 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 whitespace-pre-wrap break-all text-[11.5px] leading-relaxed text-slate-200">{output}</pre>
        <div className="mt-2"><CopyButton text={output} pushToast={pushToast} /></div>
      </>}
    </ToolShell>
  )
}

function UrlTool({ pushToast }) {
  const [text, setText] = useState('https://example.com/search?q=السلام&page=2#top')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const run = (mode) => {
    try {
      const result = parseUrlTool(text, mode)
      setOutput(typeof result === 'string' ? result : JSON.stringify(result, null, 2)); setError('')
    } catch { setOutput(''); setError(mode === 'parse' ? 'الرابط غير صالح — الصق رابطاً كاملاً يبدأ بـ https://' : 'تعذّر فك الترميز — تأكد من صحة % الترميز') }
  }
  return (
    <ToolShell icon="Link2" title="أداة الروابط URL" desc="تفكيك أي رابط إلى مكوناته، ترميز وفك ترميز المكونات، واستخراج معاملات الاستعلام.">
      <input value={text} onChange={(e) => setText(e.target.value)} dir="ltr" className={`${inputCls} text-left`} aria-label="الرابط" />
      <div className="flex flex-wrap gap-1.5 mt-2">
        <button type="button" onClick={() => run('parse')} className={primaryCls}>فكّك الرابط</button>
        <button type="button" onClick={() => run('encode')} className={ghostCls}>Encode</button>
        <button type="button" onClick={() => run('decode')} className={ghostCls}>Decode</button>
      </div>
      <ErrorNote error={error} />
      {!!output && <>
        <pre dir="ltr" className="mt-3 max-h-72 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 text-left whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-slate-200">{output}</pre>
        <div className="mt-2"><CopyButton text={output} pushToast={pushToast} /></div>
      </>}
    </ToolShell>
  )
}

function JsonTool({ pushToast }) {
  const [text, setText] = useState('{"name":"AIOS","features":["chat","builder"],"nested":{"z":1,"a":2}}')
  const [indent, setIndent] = useState(2)
  const [sortKeys, setSortKeys] = useState(true)
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const run = (minify) => {
    try { setOutput(formatJson(text, { indent, sortKeys, minify }).output); setError('') }
    catch (e) { setOutput(''); setError(`JSON غير صالح: ${e?.message || 'خطأ تحليل'}`) }
  }
  return (
    <ToolShell icon="Braces" title="منسّق JSON" desc="تنسيق وتصغير والتحقق من JSON مع ترتيب اختياري للمفاتيح وإظهار أخطاء التحليل.">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} dir="ltr" className={`${textareaCls} text-left font-mono`} aria-label="JSON الإدخال" />
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <select value={indent} onChange={(e) => setIndent(e.target.value === 'tab' ? 'tab' : Number(e.target.value))} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="المسافة البادئة">
          <option value={2}>مسافة 2</option><option value={4}>مسافة 4</option><option value="tab">Tab</option><option value={0}>بلا مسافة</option>
        </select>
        <label className="flex items-center gap-1.5 text-[10.5px] text-slate-300"><input type="checkbox" checked={sortKeys} onChange={(e) => setSortKeys(e.target.checked)} className="accent-indigo-400" /> ترتيب المفاتيح</label>
        <button type="button" onClick={() => run(false)} className={primaryCls}>نسّق</button>
        <button type="button" onClick={() => run(true)} className={ghostCls}>صغّر Minify</button>
      </div>
      <ErrorNote error={error} />
      {!!output && <>
        <pre dir="ltr" className="mt-3 max-h-72 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 text-left whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-slate-200">{output}</pre>
        <div className="flex gap-1.5 mt-2"><CopyButton text={output} pushToast={pushToast} /><DownloadButton text={output} filename="formatted.json" pushToast={pushToast} /></div>
      </>}
    </ToolShell>
  )
}

function CsvTool({ pushToast }) {
  const sampleCsv = 'الاسم,المدينة,الملاحظة\nسارة,القدس,"تحب القراءة, والكتابة"\nليان,غزة,طالبة'
  const [text, setText] = useState(sampleCsv)
  const [direction, setDirection] = useState('csv-to-json')
  const [delimiter, setDelimiter] = useState('auto')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const run = () => {
    try {
      const delim = delimiter === 'auto' ? undefined : delimiter === 'tab' ? '\t' : delimiter
      setOutput(direction === 'csv-to-json' ? JSON.stringify(csvToJson(text, delim || 'auto'), null, 2) : jsonToCsv(text, delim || ','))
      setError('')
    } catch (e) { setOutput(''); setError(e?.message || 'تعذّر التحويل') }
  }
  return (
    <ToolShell icon="FileText" title="محول CSV ↔ JSON" desc="تحويل جداول CSV إلى JSON والعكس مع دعم الفواصل المقتبسة والعناوين المكررة وفواصل , و; وTab.">
      <div className="flex flex-wrap gap-2 mb-2">
        <select value={direction} onChange={(e) => setDirection(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="اتجاه التحويل">
          <option value="csv-to-json">CSV ← JSON</option><option value="json-to-csv">JSON ← CSV</option>
        </select>
        <select value={delimiter} onChange={(e) => setDelimiter(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="الفاصل">
          <option value="auto">فاصل تلقائي</option><option value=",">فاصلة ,</option><option value=";">فاصلة منقوطة ;</option><option value="tab">Tab</option>
        </select>
        <button type="button" onClick={() => { setText(direction === 'csv-to-json' ? sampleCsv : JSON.stringify([{ الاسم: 'سارة', المدينة: 'القدس' }], null, 2)) }} className={ghostCls}>مثال</button>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className={textareaCls} aria-label="بيانات CSV أو JSON" />
      <button type="button" onClick={run} className={`${primaryCls} mt-2`}><Icon name="ArrowRightLeft" size={12} /> حوّل</button>
      <ErrorNote error={error} />
      {!!output && <>
        <pre dir="auto" className="mt-3 max-h-72 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-200">{output}</pre>
        <div className="flex gap-1.5 mt-2"><CopyButton text={output} pushToast={pushToast} /><DownloadButton text={output} filename={direction === 'csv-to-json' ? 'converted.json' : 'converted.csv'} pushToast={pushToast} /></div>
      </>}
    </ToolShell>
  )
}

function RegexTool({ pushToast }) {
  const [pattern, setPattern] = useState('([A-Za-z]+)(\\d+)')
  const [flags, setFlags] = useState({ g: true, i: false, m: false, s: false, u: true })
  const [text, setText] = useState('AIOS123 و Builder456 ثم AIOS789')
  const [matches, setMatches] = useState([])
  const [error, setError] = useState('')
  const run = () => {
    try {
      const active = Object.entries(flags).filter(([, v]) => v).map(([k]) => k).join('')
      setMatches(regexTest(text, pattern, active || 'g')); setError('')
    } catch (e) { setMatches([]); setError(`Regex غير صالح: ${e?.message || 'خطأ'}`) }
  }
  const toggle = (key) => setFlags((prev) => ({ ...prev, [key]: !prev[key] }))
  return (
    <ToolShell icon="ScanSearch" title="مختبِر Regex" desc="اختبار التعابير النمطية على نصك مع المجموعات والموقع الدقيق لكل مطابقة.">
      <div className="grid gap-2">
        <input value={pattern} onChange={(e) => setPattern(e.target.value)} dir="ltr" className={`${inputCls} text-left font-mono`} aria-label="نمط Regex" placeholder="([A-Za-z]+)(\d+)" />
        <div className="flex flex-wrap gap-1.5">
          {Object.keys(flags).map((key) => (
            <label key={key} className="flex items-center gap-1 rounded-lg border border-white/[0.08] px-2 py-1 text-[10px] font-mono text-slate-300">
              <input type="checkbox" checked={flags[key]} onChange={() => toggle(key)} className="accent-indigo-400" /> {key}
            </label>
          ))}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className={textareaCls} aria-label="نص الاختبار" />
      </div>
      <button type="button" onClick={run} className={`${primaryCls} mt-2`}><Icon name="ScanSearch" size={12} /> اختبر</button>
      <ErrorNote error={error} />
      {!!matches.length && (
        <div className="mt-3 space-y-1.5">
          <p className="text-[10.5px] font-bold text-slate-300">{matches.length} مطابقة</p>
          {matches.slice(0, 50).map((m, i) => (
            <div key={i} className="rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5 text-[10.5px]" dir="auto">
              <span className="font-mono text-emerald-200" dir="ltr">#{i + 1} @{m.index}: {m.match}</span>
              {m.groups.some(Boolean) ? <span className="text-slate-400"> · مجموعات: {m.groups.map((g) => g ?? '∅').join(' | ')}</span> : null}
            </div>
          ))}
          <CopyButton text={matches.map((m) => m.match).join('\n')} pushToast={pushToast} label="نسخ المطابقات فقط" />
        </div>
      )}
    </ToolShell>
  )
}

function DiffTool({ pushToast }) {
  const [before, setBefore] = useState('سطر أول\nسطر سيتغير\nسطر أخير')
  const [after, setAfter] = useState('سطر أول\nسطر جديد\nسطر أخير\nسطر مضاف')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const run = () => {
    try { setResult(diffLines(before, after)); setError('') }
    catch (e) { setResult(null); setError(e?.message || 'تعذّرت المقارنة') }
  }
  return (
    <ToolShell icon="GitCompare" title="مقارنة نصية سطر بسطر" desc="يعرض الأسطر المضافة والمحذوفة والثابتة بين نسختين — مفيد لمراجعة النصوص والكود.">
      <div className="grid md:grid-cols-2 gap-2">
        <div><label className="text-[10px] font-bold text-slate-400">قبل</label><textarea value={before} onChange={(e) => setBefore(e.target.value)} rows={7} className={textareaCls} /></div>
        <div><label className="text-[10px] font-bold text-slate-400">بعد</label><textarea value={after} onChange={(e) => setAfter(e.target.value)} rows={7} className={textareaCls} /></div>
      </div>
      <button type="button" onClick={run} className={`${primaryCls} mt-2`}><Icon name="GitCompare" size={12} /> قارن</button>
      <ErrorNote error={error} />
      {result ? <>
        <div className="grid grid-cols-3 gap-1.5 mt-3">
          <Stat label="مضافة" value={result.added} />
          <Stat label="محذوفة" value={result.removed} />
          <Stat label="ثابتة" value={result.unchanged} />
        </div>
        <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/25 p-2 max-h-80 overflow-auto scroll-thin font-mono text-[11px] leading-relaxed" dir="auto">
          {result.ops.map((op, i) => (
            <div key={i} className={`px-2 py-0.5 rounded ${op.type === 'added' ? 'bg-emerald-500/[0.14] text-emerald-100' : op.type === 'removed' ? 'bg-rose-500/[0.14] text-rose-100' : 'text-slate-400'}`}>
              <span dir="ltr">{op.type === 'added' ? '+' : op.type === 'removed' ? '-' : ' '}</span> {op.line || ' '}
            </div>
          ))}
        </div>
      </> : null}
    </ToolShell>
  )
}

function ColorTool({ pushToast }) {
  const [fg, setFg] = useState('#0f172a')
  const [bg, setBg] = useState('#ffffff')
  const [error, setError] = useState('')
  const parsedFg = useMemo(() => { try { return parseColor(fg) } catch { return null } }, [fg])
  const parsedBg = useMemo(() => { try { return parseColor(bg) } catch { return null } }, [bg])
  const contrast = useMemo(() => {
    try { if (parsedFg && parsedBg) return contrastRatio(parsedFg, parsedBg); return null }
    catch { return null }
  }, [parsedFg, parsedBg])
  const describe = (rgb) => rgb ? `${rgbToHex(rgb)} · RGB ${rgb.r}, ${rgb.g}, ${rgb.b} · HSL ${JSON.stringify(rgbToHsl(rgb))}` : ''
  useEffect(() => { setError((!parsedFg || !parsedBg) ? 'أحد اللونين غير صالح — استخدم #RRGGBB أو rgb(...) أو hsl(...)' : '') }, [parsedFg, parsedBg])
  return (
    <ToolShell icon="Palette" title="محول ألوان ومدقق تباين WCAG" desc="تحويل HEX وRGB وHSL، معاينة حية، وحساب نسبة التباين ومعايير وصول AA/AAA للنص العادي والكبير.">
      <div className="grid sm:grid-cols-2 gap-2">
        {[['النص / الأمامي', fg, setFg], ['الخلفية', bg, setBg]].map(([label, value, setter]) => (
          <label key={label} className="block">
            <span className="text-[10px] font-bold text-slate-400">{label}</span>
            <span className="mt-1 flex items-center gap-1.5">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => setter(e.target.value)} className="h-9 w-12 rounded-lg bg-transparent cursor-pointer" aria-label={`منتقي لون ${label}`} />
              <input value={value} onChange={(e) => setter(e.target.value)} dir="ltr" className={`${inputCls} text-left font-mono`} aria-label={label} />
            </span>
          </label>
        ))}
      </div>
      <ErrorNote error={error} />
      <div className="grid md:grid-cols-2 gap-2 mt-3">
        <div className="rounded-xl p-3 border border-white/[0.08]" style={{ background: bg, color: fg }}>
          <p className="font-extrabold">معاينة النص</p>
          <p className="text-[11px] mt-1">هذا النص الكبير يصلح لاختبار التباين بسرعة — Aa Bb 123</p>
          <p className="text-[10px] mt-1 opacity-80">نص صغير للقراءة العادية داخل الواجهة.</p>
        </div>
        <div className="space-y-1.5">
          {contrast ? <>
            <Stat label="نسبة التباين" value={`${contrast.ratio}:1`} hint={contrast.aaaNormal ? 'AAA نص عادي ✓' : contrast.aaNormal ? 'AA نص عادي ✓ · AAA بعد' : contrast.aaLarge ? 'AA نص كبير فقط' : 'غير كافٍ'} />
            <div className="flex flex-wrap gap-1"><CopyButton text={describe(parsedFg)} pushToast={pushToast} label="نسخ الأمامي" /><CopyButton text={describe(parsedBg)} pushToast={pushToast} label="نسخ الخلفية" /></div>
            <p className="text-[9.5px] text-slate-500 leading-relaxed" dir="ltr">{describe(parsedFg)}<br />{describe(parsedBg)}</p>
          </> : <p className="text-[11px] text-slate-500">أدخل لونين صالحين لعرض التباين.</p>}
        </div>
      </div>
    </ToolShell>
  )
}

function UnitsTool({ pushToast }) {
  const [category, setCategory] = useState('length')
  const [value, setValue] = useState('1')
  const [from, setFrom] = useState('km')
  const [to, setTo] = useState('m')
  const [error, setError] = useState('')
  const options = category === 'temperature' ? ['c', 'f', 'k'] : Object.keys(UNIT_CATEGORIES[category].units)
  const result = useMemo(() => {
    try { const v = convertUnits(category, value, from, to); return Number.isFinite(v) ? v : null }
    catch { return null }
  }, [category, value, from, to])
  useEffect(() => { setError(result == null ? 'قيمة أو وحدات غير صالحة' : '') }, [result])
  const changeCategory = (next) => {
    setCategory(next)
    if (next === 'temperature') { setFrom('c'); setTo('f') }
    else { const keys = Object.keys(UNIT_CATEGORIES[next].units); setFrom(keys[0]); setTo(keys[1] || keys[0]) }
  }
  const formatted = result == null ? '' : `${Number(result.toPrecision(12))} ${to}`
  return (
    <ToolShell icon="Scale" title="محول الوحدات" desc="الأطوال والكتلة والبيانات الثنائية والزمن ودرجات الحرارة — بتحويلات دقيقة وزر تبادل.">
      <div className="grid sm:grid-cols-[160px_1fr_1fr_1fr] gap-2">
        <select value={category} onChange={(e) => changeCategory(e.target.value)} className={`${inputCls} bg-[#080c16]`} aria-label="فئة الوحدة">
          {Object.entries(UNIT_CATEGORIES).map(([id, cat]) => <option key={id} value={id}>{cat.label}</option>)}
          <option value="temperature">حرارة</option>
        </select>
        <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" dir="ltr" className={`${inputCls} text-left font-mono`} aria-label="القيمة" />
        <select value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} bg-[#080c16]`} aria-label="من وحدة">{options.map((u) => <option key={u} value={u}>{u}</option>)}</select>
        <select value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} bg-[#080c16]`} aria-label="إلى وحدة">{options.map((u) => <option key={u} value={u}>{u}</option>)}</select>
      </div>
      <div className="flex gap-1.5 mt-2">
        <button type="button" onClick={() => { setFrom(to); setTo(from) }} className={ghostCls}><Icon name="ArrowRightLeft" size={12} /> تبادل</button>
        <CopyButton text={formatted} pushToast={pushToast} label="نسخ النتيجة" />
      </div>
      <ErrorNote error={error} />
      {formatted ? <div className="mt-3"><Stat label="النتيجة" value={formatted} hint={`${value} ${from} ← ${to}`} /></div> : null}
    </ToolShell>
  )
}

function LoanTool({ pushToast }) {
  const [principal, setPrincipal] = useState(10000)
  const [rate, setRate] = useState(5)
  const [months, setMonths] = useState(24)
  const [extra, setExtra] = useState(50)
  const result = useMemo(() => loanCalculator({ principal, annualRatePercent: rate, months, extraMonthly: extra }), [principal, rate, months, extra])
  const text = `القسط الشهري ${result.monthlyPayment} · إجمالي الفائدة ${result.totalInterest} · الإجمالي المدفوع ${result.totalPaid} · ${result.payoffMonths} شهر`
  return (
    <ToolShell icon="Calculator" title="حاسبة القروض والأقساط" desc="قسط شهري وفائدة كلية مع دفع إضافي شهري اختياري يختصر مدة السداد.">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[['المبلغ', principal, setPrincipal], ['الفائدة السنوية %', rate, setRate], ['الأشهر', months, setMonths], ['دفع إضافي شهري', extra, setExtra]].map(([label, value, setter]) => (
          <label key={label} className="block"><span className="text-[10px] font-bold text-slate-400">{label}</span><input type="number" min="0" step="any" value={value} onChange={(e) => setter(e.target.value)} className={`${inputCls} mt-1`} /></label>
        ))}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 mt-3">
        <Stat label="القسط الشهري" value={result.monthlyPayment} />
        <Stat label="إجمالي الفائدة" value={result.totalInterest} />
        <Stat label="الإجمالي المدفوع" value={result.totalPaid} />
        <Stat label="أشهر فعلياً" value={result.payoffMonths} hint={extra > 0 ? `مع +${extra}/شهر` : 'بلا إضافي'} />
      </div>
      <div className="mt-2"><CopyButton text={text} pushToast={pushToast} label="نسخ الملخص" /></div>
    </ToolShell>
  )
}

function InvestmentTool({ pushToast }) {
  const [principal, setPrincipal] = useState(1000)
  const [monthly, setMonthly] = useState(100)
  const [rate, setRate] = useState(7)
  const [years, setYears] = useState(5)
  const result = useMemo(() => investmentCalculator({ principal, monthly, annualReturnPercent: rate, years }), [principal, monthly, rate, years])
  const text = `القيمة المستقبلية ${result.futureValue} · المساهمات ${result.contributed} · الأرباح المركبة ${result.earnings} خلال ${result.periods} شهر`
  return (
    <ToolShell icon="TrendingUp" title="حاسبة الاستثمار المركب" desc="نمو مبلغ أولي مع مساهمات شهرية وعائد سنوي افتراضي — تقدير تعليمي لا وعد بعائد.">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[['مبلغ أولي', principal, setPrincipal], ['شهري ثابت', monthly, setMonthly], ['عائد سنوي %', rate, setRate], ['سنوات', years, setYears]].map(([label, value, setter]) => (
          <label key={label} className="block"><span className="text-[10px] font-bold text-slate-400">{label}</span><input type="number" min="0" step="any" value={value} onChange={(e) => setter(e.target.value)} className={`${inputCls} mt-1`} /></label>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1.5 mt-3">
        <Stat label="القيمة المستقبلية" value={result.futureValue} />
        <Stat label="ما ساهمته" value={result.contributed} />
        <Stat label="أرباح مركبة تقديرية" value={result.earnings} hint={`${result.periods} مساهمة شهرية`} />
      </div>
      <div className="mt-2"><CopyButton text={text} pushToast={pushToast} label="نسخ الملخص" /></div>
      <p className="text-[9.5px] text-slate-500 mt-2">حساب تبسيطي بمركّب شهري وعائد ثابت؛ الأسواق الحقيقية متقلبة والرسوم والضرائب غير مشمولة.</p>
    </ToolShell>
  )
}

function DatesTool({ pushToast }) {
  const [birth, setBirth] = useState('2000-01-15')
  const [onDate, setOnDate] = useState('2026-02-20')
  const [start, setStart] = useState('2026-01-30')
  const [daysToAdd, setDaysToAdd] = useState(30)
  const computed = useMemo(() => {
    try {
      return { age: ageOn(birth, onDate), diff: dateDifference(start, onDate), added: addToDate(start, daysToAdd) }
    } catch (e) { return { error: e?.message || 'تاريخ غير صالح' } }
  }, [birth, onDate, start, daysToAdd])
  const summary = computed.error ? '' : `العمر: ${computed.age.years} سنة و${computed.age.months} شهر و${computed.age.days} يوم (${computed.age.totalDays} يوم) · الفرق من البداية: ${computed.diff.days} يوم · إضافة ${daysToAdd} يوم: ${computed.added.toISOString().slice(0, 10)}`
  return (
    <ToolShell icon="Calendar" title="حاسبة التواريخ والعمر" desc="حساب العمر بالسنوات والأشهر والأيام، الفرق بين تاريخين، وإضافة أيام لتاريخ — مع تجاوز حدود الأشهر والسنوات الكبيسة تلقائياً.">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <label className="block"><span className="text-[10px] font-bold text-slate-400">الميلاد</span><input type="date" value={birth} onChange={(e) => setBirth(e.target.value)} className={`${inputCls} mt-1`} /></label>
        <label className="block"><span className="text-[10px] font-bold text-slate-400">العمر في تاريخ</span><input type="date" value={onDate} onChange={(e) => setOnDate(e.target.value)} className={`${inputCls} mt-1`} /></label>
        <label className="block"><span className="text-[10px] font-bold text-slate-400">تاريخ البداية</span><input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={`${inputCls} mt-1`} /></label>
        <label className="block"><span className="text-[10px] font-bold text-slate-400">أيام للإضافة</span><input type="number" value={daysToAdd} onChange={(e) => setDaysToAdd(e.target.value)} className={`${inputCls} mt-1`} /></label>
      </div>
      <ErrorNote error={computed.error || ''} />
      {!computed.error ? <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 mt-3">
          <Stat label="العمر" value={`${computed.age.years}س · ${computed.age.months}ش · ${computed.age.days}ي`} hint={`${computed.age.totalDays} يوم إجمالي`} />
          <Stat label="الفرق بالأيام" value={computed.diff.days} hint={computed.diff.direction} />
          <Stat label="الفرق بالساعات" value={computed.diff.hours.toLocaleString('en')} />
          <Stat label="بعد الإضافة" value={computed.added.toISOString().slice(0, 10)} hint={`${daysToAdd >= 0 ? '+' : ''}${daysToAdd} يوم`} />
        </div>
        <div className="mt-2"><CopyButton text={summary} pushToast={pushToast} label="نسخ الملخص" /></div>
      </> : null}
    </ToolShell>
  )
}

function LoremTool({ pushToast }) {
  const [language, setLanguage] = useState('ar')
  const [unit, setUnit] = useState('sentences')
  const [count, setCount] = useState(3)
  const [output, setOutput] = useState(() => generateLorem())
  const generate = () => setOutput(generateLorem({ language, unit, count }))
  return (
    <ToolShell icon="BookOpen" title="مولّد نص تجريبي Lorem" desc="جمل وفقرات عربية أو إنجليزية جاهزة للتصميم والعروض والاختبارات، بعدد دقيق حسب الوحدة المختارة.">
      <div className="flex flex-wrap gap-2">
        <select value={language} onChange={(e) => setLanguage(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="لغة النص">
          <option value="ar">عربي</option><option value="en">English</option>
        </select>
        <select value={unit} onChange={(e) => setUnit(e.target.value)} className="field rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="وحدة النص">
          <option value="sentences">جمل</option><option value="paragraphs">فقرات</option><option value="words">كلمات</option>
        </select>
        <input type="number" min="1" max="100" value={count} onChange={(e) => setCount(e.target.value)} className="field w-24 rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="العدد" />
        <button type="button" onClick={generate} className={primaryCls}><Icon name="RefreshCw" size={12} /> توليد</button>
      </div>
      <pre dir="auto" className="mt-3 max-h-72 overflow-auto scroll-thin rounded-xl border border-white/[0.07] bg-black/25 p-3 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-slate-200">{output}</pre>
      <div className="flex gap-1.5 mt-2"><CopyButton text={output} pushToast={pushToast} /><DownloadButton text={output} filename="lorem.txt" pushToast={pushToast} /></div>
    </ToolShell>
  )
}

function PaletteTool({ pushToast }) {
  const [preview, setPreview] = useState('')
  const [palette, setPalette] = useState([])
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const onFile = (file) => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    setPalette([])
    setError('')
    const img = new Image()
    img.onload = () => {
      try {
        const max = 160
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        setPalette(quantizeColors(data, 8))
      } catch { setError('تعذّرت قراءة ألوان الصورة في هذا المتصفح') }
    }
    img.onerror = () => setError('ملف الصورة غير صالح')
    img.src = url
  }
  const paletteText = palette.map((c) => `${c.hex}  RGB(${c.r}, ${c.g}, ${c.b})  ×${c.count}`).join('\n')
  return (
    <ToolShell icon="Image" title="استخراج لوحة ألوان صورة" desc="ارفع أي صورة من جهازك لاستخراج ألوانها السائدة تلقائياً — الصورة لا تغادر جهازك.">
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} aria-label="ملف الصورة" />
      <button type="button" onClick={() => inputRef.current?.click()} className={primaryCls}><Icon name="Image" size={13} /> اختر صورة من الجهاز</button>
      <ErrorNote error={error} />
      {!!preview && <img src={preview} alt="معاينة الصورة المرفوعة" className="mt-3 max-h-64 rounded-xl border border-white/[0.08] object-contain bg-black/30" />}
      {!!palette.length && <>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-3">
          {palette.map((c) => (
            <button key={c.hex} type="button" onClick={() => copyText(c.hex, pushToast, `نُسخ اللون ${c.hex}`)} className="overflow-hidden rounded-xl border border-white/[0.08] text-right hover:border-emerald-300/40" title="نسخ HEX">
              <span className="block h-12" style={{ background: c.hex }} />
              <span className="block px-2 py-1.5 bg-black/30" dir="ltr"><b className="text-[10.5px] text-slate-100">{c.hex}</b><span className="block text-[9px] text-slate-500">RGB {c.r},{c.g},{c.b} · ×{c.count}</span></span>
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 mt-2"><CopyButton text={paletteText} pushToast={pushToast} label="نسخ اللوحة" /><DownloadButton text={paletteText} filename="color-palette.txt" pushToast={pushToast} /></div>
      </>}
    </ToolShell>
  )
}

function MarkdownTool({ pushToast }) {
  const [text, setText] = useState('# عنوان تجريبي\n\nاكتب **نصاً قوياً** و[رابطاً آمناً](https://example.com).\n\n- نقطة أولى\n- نقطة ثانية\n\n> اقتباس قصير')
  const html = useMemo(() => markdownToHtml(text), [text])
  const downloadHtml = async () => {
    const doc = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>مستند Markdown</title><style>body{font-family:Tahoma,Arial,sans-serif;line-height:1.8;max-width:860px;margin:40px auto;padding:0 20px;color:#17202b}pre{background:#f3f4f6;padding:12px;border-radius:10px;overflow:auto}blockquote{border-right:4px solid #d1d5db;margin:16px 0;padding:4px 14px;color:#4b5563}img{max-width:100%}</style></head><body>${html}</body></html>`
    try { await saveTextFile(doc, 'markdown-preview.html', 'text/html;charset=utf-8'); pushToast('نُزّلت صفحة HTML', 'ok') }
    catch { pushToast('تعذّر التنزيل', 'error') }
  }
  return (
    <ToolShell icon="FileText" title="محرر ومعاينة Markdown آمنة" desc="اكتب Markdown وشاهد HTML حياً — النصوص تُهرّب تلقائياً فلا تُنفّذ وسوم الحقن داخل المعاينة.">
      <div className="grid lg:grid-cols-2 gap-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} dir="auto" className={`${textareaCls} font-mono`} aria-label="نص Markdown" />
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 min-h-[260px] overflow-auto scroll-thin markdown-preview" dir="auto">
          <div dangerouslySetInnerHTML={{ __html: html || '<p class="text-slate-500">ابدأ الكتابة لعرض المعاينة…</p>' }} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        <CopyButton text={html} pushToast={pushToast} label="نسخ HTML" />
        <button type="button" onClick={downloadHtml} className={ghostCls}><Icon name="Download" size={12} /> تنزيل صفحة HTML</button>
      </div>
    </ToolShell>
  )
}

function DecisionTool({ pushToast }) {
  const [itemsText, setItemsText] = useState('خيار أول\nخيار ثانٍ\nخيار ثالث\nخيار رابع')
  const [count, setCount] = useState(1)
  const [unique, setUnique] = useState(true)
  const [result, setResult] = useState([])
  const [dice, setDice] = useState(null)
  const items = itemsText.split('\n').map((x) => x.trim()).filter(Boolean)
  const pick = () => setResult(pickRandomItems(items, count, unique))
  const shuffle = () => setResult(shuffleList(items))
  return (
    <ToolShell icon="Sparkles" title="مختار عشوائي وحجر نرد" desc="اختيار عشوائي من قائمة أو خلط كامل أو رمية نرد — كل شيء محلي وفوري.">
      <textarea value={itemsText} onChange={(e) => setItemsText(e.target.value)} rows={6} className={textareaCls} aria-label="قائمة الخيارات" />
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <input type="number" min="1" max="100" value={count} onChange={(e) => setCount(e.target.value)} className="field w-24 rounded-lg px-2 py-1.5 text-[11px] bg-[#080c16]" aria-label="عدد الاختيارات" />
        <label className="flex items-center gap-1.5 text-[10.5px] text-slate-300"><input type="checkbox" checked={unique} onChange={(e) => setUnique(e.target.checked)} className="accent-indigo-400" /> بدون تكرار</label>
        <button type="button" onClick={pick} disabled={!items.length} className={primaryCls}><Icon name="Sparkles" size={12} /> اختر عشوائياً</button>
        <button type="button" onClick={shuffle} disabled={!items.length} className={ghostCls}><Icon name="RefreshCw" size={12} /> اخلط القائمة</button>
        <button type="button" onClick={() => setDice(1 + Math.floor(Math.random() * 6))} className={ghostCls}><Icon name="Play" size={12} /> ارمِ نرداً</button>
      </div>
      {!!result.length && (
        <div className="mt-3 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.08] p-3">
          <p className="text-[10px] font-bold text-emerald-200 mb-1.5">النتيجة</p>
          <ol className="list-decimal ps-5 space-y-1 text-[12px] font-semibold text-emerald-50">{result.map((item, i) => <li key={i}>{item}</li>)}</ol>
          <div className="mt-2"><CopyButton text={result.join('\n')} pushToast={pushToast} /></div>
        </div>
      )}
      {dice != null ? <p className="mt-2 text-[12px] font-bold text-slate-200">النرد: <span className="text-indigo-200 text-[16px]">{dice}</span></p> : null}
    </ToolShell>
  )
}

function RomanTool({ pushToast }) {
  const [mode, setMode] = useState('to')
  const [value, setValue] = useState('2026')
  const [error, setError] = useState('')
  const output = useMemo(() => {
    if (!value.trim()) { setError(''); return '' }
    try {
      const out = mode === 'to' ? toRoman(Number(value)) : String(fromRoman(value))
      setError('')
      return out
    } catch (e) { setError(e.message); return '' }
  }, [mode, value])
  return (
    <ToolShell icon="Type" title="أرقام رومانية" desc="تحويل بين الرقم العربي والروماني (1 ← 3999) مع تحقق من الصيغة القياسية.">
      <div className="flex gap-1.5 mb-3">
        <button type="button" onClick={() => setMode('to')} className={mode === 'to' ? primaryCls : ghostCls}>عربي ← روماني</button>
        <button type="button" onClick={() => setMode('from')} className={mode === 'from' ? primaryCls : ghostCls}>روماني ← عربي</button>
      </div>
      <input value={value} onChange={(e) => setValue(e.target.value)} className={inputCls} placeholder={mode === 'to' ? 'مثال: 2026' : 'مثال: MMXXVI'} dir="ltr" aria-label="الرقم المراد تحويله" />
      <ErrorNote error={error} />
      {output ? <div className="mt-3 flex items-center gap-2"><p className="flex-1 rounded-xl bg-black/25 px-3 py-2.5 text-center text-[18px] font-black text-emerald-200" dir="ltr">{output}</p><CopyButton text={output} pushToast={pushToast} /></div> : null}
    </ToolShell>
  )
}

function MorseTool({ pushToast }) {
  const [mode, setMode] = useState('encode')
  const [text, setText] = useState(mode === 'encode' ? 'HELLO WORLD' : '.... . .-.. .-.. ---')
  const output = useMemo(() => (mode === 'encode' ? morseEncode(text) : morseDecode(text)), [mode, text])
  return (
    <ToolShell icon="Radio" title="شفرة مورس" desc="ترميز النص إلى نقاط وشرطات وفكها — المسافة بين الكلمات تظهر / .">
      <div className="flex gap-1.5 mb-3">
        <button type="button" onClick={() => { setMode('encode'); setText('HELLO WORLD') }} className={mode === 'encode' ? primaryCls : ghostCls}>نص ← مورس</button>
        <button type="button" onClick={() => { setMode('decode'); setText('.... . .-.. .-.. ---') }} className={mode === 'decode' ? primaryCls : ghostCls}>مورس ← نص</button>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={textareaCls} dir="ltr" aria-label="النص" />
      <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-black/25 px-3 py-2.5 text-[13px] leading-relaxed text-slate-100" dir="ltr">{output || '—'}</p>
      <div className="mt-2"><CopyButton text={output} pushToast={pushToast} /></div>
    </ToolShell>
  )
}

function CaesarTool({ pushToast }) {
  const [text, setText] = useState('Hello AIOS')
  const [shift, setShift] = useState(3)
  const [decode, setDecode] = useState(false)
  const output = useMemo(() => caesarCipher(text, shift, decode), [text, shift, decode])
  return (
    <ToolShell icon="Lock" title="شفرة سيزار" desc="إزاحة حروف ثابتة (1-25) — تشفير وفك للحروف اللاتينية.">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={textareaCls} dir="auto" aria-label="النص" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400">الإزاحة
          <input type="number" min="1" max="25" value={shift} onChange={(e) => setShift(Math.max(1, Math.min(25, Number(e.target.value) || 1)))} className={`${inputCls} w-20`} dir="ltr" aria-label="مقدار الإزاحة" />
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-300"><input type="checkbox" checked={decode} onChange={(e) => setDecode(e.target.checked)} className="h-4 w-4 accent-emerald-400" /> فك التشفير</label>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-black/25 px-3 py-2.5 text-[13px] leading-relaxed text-slate-100" dir="auto">{output || '—'}</p>
      <div className="mt-2"><CopyButton text={output} pushToast={pushToast} /></div>
    </ToolShell>
  )
}

function BaseConvertTool({ pushToast }) {
  const [value, setValue] = useState('255')
  const [fromBase, setFromBase] = useState(10)
  const [toBase, setToBase] = useState(16)
  const [error, setError] = useState('')
  const output = useMemo(() => {
    if (!value.trim()) { setError(''); return '' }
    try { setError(''); return convertBase(value, fromBase, toBase) } catch (e) { setError(e.message); return '' }
  }, [value, fromBase, toBase])
  const bases = [2, 8, 10, 16]
  return (
    <ToolShell icon="Code2" title="محول الأساس العددي" desc="تحويل بين الثنائي والثماني والعشري والست عشري بأرقام كبيرة (BigInt).">
      <input value={value} onChange={(e) => setValue(e.target.value)} className={inputCls} placeholder="الرقم" dir="ltr" aria-label="الرقم" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="text-[11px] font-bold text-slate-400">من أساس
          <select value={fromBase} onChange={(e) => setFromBase(Number(e.target.value))} className={`${inputCls} ms-1 w-24`} dir="ltr" aria-label="الأساس الأصلي">{bases.map((b) => <option key={b} value={b}>{b}</option>)}</select>
        </label>
        <label className="text-[11px] font-bold text-slate-400">إلى أساس
          <select value={toBase} onChange={(e) => setToBase(Number(e.target.value))} className={`${inputCls} ms-1 w-24`} dir="ltr" aria-label="الأساس الهدف">{bases.map((b) => <option key={b} value={b}>{b}</option>)}</select>
        </label>
      </div>
      <ErrorNote error={error} />
      {output ? <div className="mt-3 flex items-center gap-2"><p className="flex-1 rounded-xl bg-black/25 px-3 py-2.5 text-center font-mono text-[15px] font-bold text-emerald-200" dir="ltr">{output}</p><CopyButton text={output} pushToast={pushToast} /></div> : null}
    </ToolShell>
  )
}

function CountdownTool({ pushToast }) {
  const [parts, setParts] = useState({ h: 0, m: 5, s: 0 })
  const [remaining, setRemaining] = useState(300)
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (!running) return undefined
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          setRunning(false)
          pushToast('انتهى العدّاد التنازلي', 'ok')
          return 0
        }
        return r - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [running, pushToast])
  const setPart = (key, v) => {
    const next = { ...parts, [key]: Math.max(0, Number(v) || 0) }
    setParts(next)
    setRunning(false)
    setRemaining(next.h * 3600 + next.m * 60 + next.s)
  }
  return (
    <ToolShell icon="Clock" title="عدّاد تنازلي" desc="اضبط الساعات والدقائق والثواني ثم ابدأ — تنبيه عند الانتهاء طالما الصفحة مفتوحة.">
      <div className="grid grid-cols-3 gap-2">
        {[['h', 'ساعات'], ['m', 'دقائق'], ['s', 'ثوانٍ']].map(([key, label]) => (
          <label key={key} className="block text-[11px] font-bold text-slate-400">{label}
            <input type="number" min="0" value={parts[key]} onChange={(e) => setPart(key, e.target.value)} className={`${inputCls} mt-1 text-center`} dir="ltr" aria-label={label} />
          </label>
        ))}
      </div>
      <p className="mt-3 text-center text-[34px] font-black tabular-nums text-white" dir="ltr">{formatCountdown(remaining)}</p>
      <div className="mt-1 flex justify-center gap-1.5">
        <button type="button" className={primaryCls} disabled={remaining === 0} onClick={() => setRunning((v) => !v)}>{running ? 'إيقاف مؤقت' : 'بدء العدّ'} </button>
        <button type="button" className={ghostCls} onClick={() => { setRunning(false); setRemaining(parts.h * 3600 + parts.m * 60 + parts.s) }}>إعادة ضبط</button>
      </div>
    </ToolShell>
  )
}

function BmiTool() {
  const [weight, setWeight] = useState('')
  const [height, setHeight] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const calc = () => {
    try { setResult(bmiCalculator(weight, height)); setError('') } catch (e) { setResult(null); setError(e.message) }
  }
  return (
    <ToolShell icon="Heart" title="حاسبة مؤشر الكتلة BMI" desc="الوزن بالكيلوغرام والطول بالسنتيمتر — مؤشر إرشادي لا يغني عن طبيب.">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-[11px] font-bold text-slate-400">الوزن (كغ)
          <input type="number" value={weight} onChange={(e) => setWeight(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label="الوزن بالكيلوغرام" />
        </label>
        <label className="block text-[11px] font-bold text-slate-400">الطول (سم)
          <input type="number" value={height} onChange={(e) => setHeight(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label="الطول بالسنتيمتر" />
        </label>
      </div>
      <button type="button" className={`${primaryCls} mt-3`} onClick={calc}>حساب المؤشر</button>
      <ErrorNote error={error} />
      {result ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Stat label="المؤشر BMI" value={result.bmi} />
          <Stat label="التصنيف" value={result.category} />
          <Stat label="الوزن الصحي التقريبي" value={`${result.healthyRangeKg[0]}–${result.healthyRangeKg[1]} كغ`} />
        </div>
      ) : null}
    </ToolShell>
  )
}

function PercentTool() {
  const [type, setType] = useState('of')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const hints = {
    of: ['النسبة المئوية', 'العدد الكلي'],
    whatPercent: ['الجزء', 'الكل'],
    change: ['القيمة الجديدة', 'القيمة الأصلية'],
    increase: ['النسبة المئوية', 'القيمة الأصلية'],
  }
  const calc = () => {
    try { setResult(percentageCalc(type, a, b)); setError('') } catch (e) { setResult(null); setError(e.message) }
  }
  return (
    <ToolShell icon="Calculator" title="حاسبة النسب المئوية" desc="نسبة من عدد، الجزء من الكل، ونسبة التغير والزيادة.">
      <div className="flex flex-wrap gap-1.5 mb-3">
        {[['of', 'النسبة من العدد'], ['whatPercent', 'الجزء من الكل'], ['change', 'نسبة التغير'], ['increase', 'زيادة بنسبة']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setType(id)} className={type === id ? primaryCls : ghostCls}>{label}</button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-[11px] font-bold text-slate-400">{hints[type][0]}
          <input type="number" value={a} onChange={(e) => setA(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label={hints[type][0]} />
        </label>
        <label className="block text-[11px] font-bold text-slate-400">{hints[type][1]}
          <input type="number" value={b} onChange={(e) => setB(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label={hints[type][1]} />
        </label>
      </div>
      <button type="button" className={`${primaryCls} mt-3`} onClick={calc}>حساب</button>
      <ErrorNote error={error} />
      {result ? <p className="mt-3 rounded-xl bg-emerald-500/[0.1] px-3 py-2.5 text-[13px] font-bold text-emerald-100" role="status">{result.label} = {result.value}{result.suffix || ''}</p> : null}
    </ToolShell>
  )
}

function BillTool() {
  const [total, setTotal] = useState('')
  const [tip, setTip] = useState(10)
  const [people, setPeople] = useState(2)
  const result = useMemo(() => splitBill(total, tip, people), [total, tip, people])
  return (
    <ToolShell icon="Wallet" title="تقسيم الفاتورة" desc="المبلغ مع البقشيش مقسومًا على الأشخاص.">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-[11px] font-bold text-slate-400">المبلغ
          <input type="number" value={total} onChange={(e) => setTotal(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label="مبلغ الفاتورة" />
        </label>
        <label className="block text-[11px] font-bold text-slate-400">البقشيش %
          <input type="number" min="0" value={tip} onChange={(e) => setTip(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label="نسبة البقشيش" />
        </label>
        <label className="block text-[11px] font-bold text-slate-400">الأشخاص
          <input type="number" min="1" value={people} onChange={(e) => setPeople(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label="عدد الأشخاص" />
        </label>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-4">
        <Stat label="المبلغ" value={result.subtotal} />
        <Stat label="البقشيش" value={result.tip} />
        <Stat label="الإجمالي" value={result.grandTotal} />
        <Stat label="نصيب الفرد" value={result.perPerson} />
      </div>
    </ToolShell>
  )
}

function PassphraseTool({ pushToast }) {
  const [words, setWords] = useState(4)
  const [separator, setSeparator] = useState('-')
  const [includeNumber, setIncludeNumber] = useState(true)
  const [capitalize, setCapitalize] = useState(false)
  const [passphrase, setPassphrase] = useState('')
  return (
    <ToolShell icon="Key" title="عبارة مرور سهلة الحفظ" desc="كلمات عشوائية يسهل تذكّرها ويصعب تخمينها — خيار أمن وأسهل من كلمة عشوائية.">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-[11px] font-bold text-slate-400">عدد الكلمات
          <input type="number" min="2" max="10" value={words} onChange={(e) => setWords(Math.max(2, Math.min(10, Number(e.target.value) || 4)))} className={`${inputCls} mt-1`} dir="ltr" aria-label="عدد الكلمات" />
        </label>
        <label className="block text-[11px] font-bold text-slate-400">الفاصل
          <select value={separator} onChange={(e) => setSeparator(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" aria-label="فاصل الكلمات">
            <option value="-">شرطة -</option><option value="_">شرطة سفلية _</option><option value=".">نقطة .</option><option value=" ">مسافة</option>
          </select>
        </label>
        <div className="flex items-end gap-3 pb-1">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300"><input type="checkbox" checked={includeNumber} onChange={(e) => setIncludeNumber(e.target.checked)} className="h-4 w-4 accent-emerald-400" /> رقم ختامي</label>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300"><input type="checkbox" checked={capitalize} onChange={(e) => setCapitalize(e.target.checked)} className="h-4 w-4 accent-emerald-400" /> أول حرف كبير</label>
        </div>
      </div>
      <button type="button" className={`${primaryCls} mt-3`} onClick={() => setPassphrase(generatePassphrase({ words, separator, includeNumber, capitalize }))}>توليد عبارة</button>
      {passphrase ? (
        <div className="mt-3 flex items-center gap-2">
          <p className="flex-1 break-all rounded-xl bg-black/25 px-3 py-2.5 text-center font-mono text-[13px] font-bold text-emerald-200" dir="ltr">{passphrase}</p>
          <CopyButton text={passphrase} pushToast={pushToast} />
        </div>
      ) : null}
    </ToolShell>
  )
}

function Base32Tool({ pushToast }) {
  const [mode, setMode] = useState('encode')
  const [text, setText] = useState('مرحبا بالعالم')
  const [error, setError] = useState('')
  const output = useMemo(() => {
    if (!text) { setError(''); return '' }
    try { setError(''); return mode === 'encode' ? base32Encode(text) : base32Decode(text) } catch (e) { setError(e.message); return '' }
  }, [mode, text])
  return (
    <ToolShell icon="FileCode2" title="Base32" desc="ترميز UTF-8 بصيغة Base32 (RFC 4648) وفكّه — مثل Base64 لكن بحروف وأرقام فقط.">
      <div className="flex gap-1.5 mb-3">
        <button type="button" onClick={() => setMode('encode')} className={mode === 'encode' ? primaryCls : ghostCls}>ترميز</button>
        <button type="button" onClick={() => setMode('decode')} className={mode === 'decode' ? primaryCls : ghostCls}>فك ترميز</button>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className={textareaCls} dir="auto" aria-label="النص" />
      <ErrorNote error={error} />
      {output ? <p className="mt-3 whitespace-pre-wrap break-all rounded-xl bg-black/25 px-3 py-2.5 text-[12px] leading-relaxed text-slate-100" dir="auto">{output}</p> : null}
      <div className="mt-2"><CopyButton text={output} pushToast={pushToast} /></div>
    </ToolShell>
  )
}

function JsonPathTool({ pushToast }) {
  const [json, setJson] = useState('{\n  "users": [\n    { "name": "أحمد", "age": 30 },\n    { "name": "سارة", "age": 25 }\n  ]\n}')
  const [path, setPath] = useState('users[0].name')
  const [error, setError] = useState('')
  const output = useMemo(() => {
    try { setError(''); return JSON.stringify(jsonPathGet(json, path), null, 2) } catch (e) { setError(e.message); return '' }
  }, [json, path])
  return (
    <ToolShell icon="Search" title="مستخرج مسار JSON" desc="استخرج قيمة بمسار مثل users[0].name أو a.b — اترك المسار فارغًا لعرض الكل.">
      <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={5} className={`${textareaCls} font-mono`} dir="ltr" aria-label="نص JSON" />
      <input value={path} onChange={(e) => setPath(e.target.value)} className={`${inputCls} mt-2 font-mono`} placeholder="users[0].name" dir="ltr" aria-label="مسار JSON" />
      <ErrorNote error={error} />
      {output ? <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-black/25 px-3 py-2.5 text-[12px] leading-relaxed text-slate-100" dir="ltr">{output}</pre> : null}
      <div className="mt-2"><CopyButton text={output} pushToast={pushToast} /></div>
    </ToolShell>
  )
}

function CsvStatsTool({ pushToast }) {
  const [csv, setCsv] = useState('المنتج,المبيعات,السعر\nأحمد,10,100\nسارة,20,150\nعمر,30,200')
  const [error, setError] = useState('')
  const stats = useMemo(() => {
    try { setError(''); return csvColumnStats(csv) } catch (e) { setError(e.message); return [] }
  }, [csv])
  const textOut = stats.map((s) => (s.numeric ? `${s.name}: عدد ${s.count} · متوسط ${s.avg} · أدنى ${s.min} · أعلى ${s.max} · مجموع ${s.sum}` : `${s.name}: غير رقمي (${s.count} قيمة)`)).join('\n')
  return (
    <ToolShell icon="BarChart3" title="إحصائيات أعمدة CSV" desc="متوسط وأدنى وأعلى ومجموع كل عمود رقمي في جدولك.">
      <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={5} className={textareaCls} dir="auto" aria-label="جدول CSV" />
      <ErrorNote error={error} />
      {stats.length ? (
        <ul className="mt-3 space-y-1.5">
          {stats.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[11px]">
              <span className="font-bold text-slate-100">{s.name}</span>
              {s.numeric ? <span className="text-slate-400">عدد {s.count} · متوسط <b className="text-emerald-200" dir="ltr">{s.avg}</b> · أدنى <b dir="ltr">{s.min}</b> · أعلى <b dir="ltr">{s.max}</b></span> : <span className="text-slate-500">غير رقمي</span>}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2"><CopyButton text={textOut} pushToast={pushToast} label="نسخ الملخص" /></div>
    </ToolShell>
  )
}

function FakeDataTool({ pushToast }) {
  const [count, setCount] = useState(5)
  const [rows, setRows] = useState(() => generateFakeRows(5))
  const tsv = rows.map((r) => [r.id, r.name, r.city, r.email, r.phone].join('\t')).join('\n')
  const json = JSON.stringify(rows, null, 2)
  return (
    <ToolShell icon="Users" title="بيانات وهمية عربية" desc="صفوف اختبار بأسماء ومدن وهواتف مولّدة محليًا — للاختبار فقط لا تستخدمها كبيانات حقيقية.">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[11px] font-bold text-slate-400">عدد الصفوف
          <input type="number" min="1" max="100" value={count} onChange={(e) => setCount(Math.max(1, Math.min(100, Number(e.target.value) || 5)))} className={`${inputCls} ms-1 w-20`} dir="ltr" aria-label="عدد الصفوف" />
        </label>
        <button type="button" className={primaryCls} onClick={() => setRows(generateFakeRows(count))}>توليد جديد</button>
        <CopyButton text={tsv} pushToast={pushToast} label="نسخ TSV" />
        <DownloadButton text={json} filename="fake-data.json" pushToast={pushToast} label="تنزيل JSON" />
      </div>
      <div className="mt-3 overflow-x-auto scroll-thin rounded-xl border border-white/[0.07]">
        <table className="w-full min-w-[520px] text-right text-[11px]">
          <thead><tr className="bg-white/[0.05] text-slate-400">{['#', 'الاسم', 'المدينة', 'البريد', 'الهاتف'].map((h) => <th key={h} className="px-2.5 py-2 font-bold">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-white/[0.05] text-slate-300">
                <td className="px-2.5 py-1.5" dir="ltr">{r.id}</td><td className="px-2.5 py-1.5">{r.name}</td><td className="px-2.5 py-1.5">{r.city}</td>
                <td className="px-2.5 py-1.5" dir="ltr">{r.email}</td><td className="px-2.5 py-1.5" dir="ltr">{r.phone}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ToolShell>
  )
}

function PaletteGenTool({ pushToast }) {
  const [hue, setHue] = useState(160)
  const [harmony, setHarmony] = useState('analogous')
  const colors = useMemo(() => {
    const offsets = harmony === 'analogous' ? [0, 35, 70, 150, 210]
      : harmony === 'complementary' ? [0, 180, 20, 200, 90]
        : harmony === 'triadic' ? [0, 120, 240, 30, 270]
          : [0, 8, 16, 24, 32]
    return offsets.map((off, i) => {
      const h = ((hue + off) % 360 + 360) % 360
      const s = harmony === 'monochrome' ? 65 : 55 + ((i * 13) % 30)
      const l = harmony === 'monochrome' ? 32 + i * 12 : 45 + ((i * 11) % 25)
      return rgbToHex(hslToRgb({ h, s, l }))
    })
  }, [hue, harmony])
  return (
    <ToolShell icon="Palette" title="مولّد لوحات ألوان متناسقة" desc="اختر درجة لون وأسلوب تناسق وانسخ أي لون بنقرة.">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[11px] font-bold text-slate-400">الدرجة
          <input type="range" min="0" max="360" value={hue} onChange={(e) => setHue(Number(e.target.value))} className="w-36 accent-emerald-400" aria-label="درجة اللون" />
          <span dir="ltr">{hue}°</span>
        </label>
        <label className="text-[11px] font-bold text-slate-400">الأسلوب
          <select value={harmony} onChange={(e) => setHarmony(e.target.value)} className={`${inputCls} ms-1 w-36`}>
            <option value="analogous">متجاور Analogous</option>
            <option value="complementary">متمم Complementary</option>
            <option value="triadic">ثلاثي Triadic</option>
            <option value="monochrome">أحادي Monochrome</option>
          </select>
        </label>
      </div>
      <div className="mt-3 grid grid-cols-5 gap-2">
        {colors.map((hex) => (
          <button key={hex} type="button" onClick={() => copyText(hex, pushToast, `نُسخ اللون ${hex}`)} className="overflow-hidden rounded-xl border border-white/10 text-left transition hover:scale-[1.03]" dir="ltr">
            <span className="block h-14 w-full" style={{ background: hex }} />
            <span className="block bg-black/30 px-2 py-1 text-center font-mono text-[10px] font-bold text-slate-100">{hex}</span>
          </button>
        ))}
      </div>
      <div className="mt-2"><CopyButton text={colors.join(', ')} pushToast={pushToast} label="نسخ الكل" /></div>
    </ToolShell>
  )
}

function ShareLinksTool({ pushToast }) {
  const [tab, setTab] = useState('wa')
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const waLink = useMemo(() => {
    const digits = phone.replace(/\D/g, '')
    return digits ? `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}` : ''
  }, [phone, message])
  const mailLink = useMemo(() => {
    const params = new URLSearchParams()
    if (subject) params.set('subject', subject)
    if (body) params.set('body', body)
    const qs = params.toString()
    return email ? `mailto:${email}${qs ? `?${qs}` : ''}` : ''
  }, [email, subject, body])
  const link = tab === 'wa' ? waLink : mailLink
  return (
    <ToolShell icon="Send" title="منشئ روابط مشاركة" desc="روابط واتساب wa.me وبريد mailto جاهزة للنسخ أو الفتح — تُبنى محليًا.">
      <div className="flex gap-1.5 mb-3">
        <button type="button" onClick={() => setTab('wa')} className={tab === 'wa' ? primaryCls : ghostCls}>واتساب</button>
        <button type="button" onClick={() => setTab('mail')} className={tab === 'mail' ? primaryCls : ghostCls}>بريد إلكتروني</button>
      </div>
      {tab === 'wa' ? (
        <div className="space-y-2">
          <label className="block text-[11px] font-bold text-slate-400">رقم الهاتف الدولي (أرقام فقط)
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" placeholder="9705xxxxxxxx" aria-label="رقم واتساب" />
          </label>
          <label className="block text-[11px] font-bold text-slate-400">الرسالة المسبقة
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} className={`${textareaCls} mt-1`} aria-label="رسالة واتساب" />
          </label>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-[11px] font-bold text-slate-400">البريد المستلم
            <input value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputCls} mt-1`} dir="ltr" placeholder="name@example.com" aria-label="البريد المستلم" />
          </label>
          <label className="block text-[11px] font-bold text-slate-400">الموضوع
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className={`${inputCls} mt-1`} aria-label="موضوع البريد" />
          </label>
          <label className="block text-[11px] font-bold text-slate-400">نص الرسالة
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} className={`${textareaCls} mt-1`} aria-label="نص البريد" />
          </label>
        </div>
      )}
      {link ? (
        <div className="mt-3 flex items-center gap-2">
          <p className="min-w-0 flex-1 break-all rounded-xl bg-black/25 px-3 py-2.5 font-mono text-[11px] text-emerald-200" dir="ltr">{link}</p>
          <CopyButton text={link} pushToast={pushToast} />
          <a href={link} target="_blank" rel="noreferrer" className={ghostCls}>فتح</a>
        </div>
      ) : <p className="mt-2 text-[11px] text-slate-500">أدخل البيانات لبناء الرابط.</p>}
    </ToolShell>
  )
}

const TOOL_DEFS = [
  { id: 'text-stats', title: 'محلل النص', desc: 'كلمات وقراءة وكلام', icon: 'BarChart3', Component: TextStatsTool },
  { id: 'text-transform', title: 'تحويل النص', desc: 'حالة وslug وأسطر', icon: 'Type', Component: TextTransformTool },
  { id: 'password', title: 'كلمة مرور آمنة', desc: 'توليد وقوة', icon: 'Key', Component: PasswordTool },
  { id: 'uuid', title: 'مولد UUID', desc: 'معرفات v4', icon: 'Braces', Component: UuidTool },
  { id: 'hash', title: 'بصمة SHA', desc: 'SHA-256/384/512', icon: 'ShieldCheck', Component: HashTool },
  { id: 'base64', title: 'Base64 عربي', desc: 'تشفير UTF-8', icon: 'Code2', Component: Base64Tool },
  { id: 'url', title: 'أداة URL', desc: 'تفكيك وترميز', icon: 'Link2', Component: UrlTool },
  { id: 'json', title: 'منسق JSON', desc: 'تنسيق وتصغير', icon: 'Braces', Component: JsonTool },
  { id: 'csv', title: 'CSV ↔ JSON', desc: 'تحويل جداول', icon: 'FileText', Component: CsvTool },
  { id: 'regex', title: 'مختبر Regex', desc: 'مطابقات ومجموعات', icon: 'ScanSearch', Component: RegexTool },
  { id: 'diff', title: 'مقارنة نصية', desc: 'إضافة وحذف', icon: 'GitCompare', Component: DiffTool },
  { id: 'color', title: 'ألوان وتباين', desc: 'HEX/RGB/HSL + WCAG', icon: 'Palette', Component: ColorTool },
  { id: 'units', title: 'محول وحدات', desc: 'طول وكتلة وحرارة', icon: 'Scale', Component: UnitsTool },
  { id: 'loan', title: 'حاسبة قروض', desc: 'أقساط وفائدة', icon: 'Calculator', Component: LoanTool },
  { id: 'investment', title: 'استثمار مركب', desc: 'نمو ومساهمات', icon: 'TrendingUp', Component: InvestmentTool },
  { id: 'dates', title: 'تواريخ وعمر', desc: 'فرق وإضافة أيام', icon: 'Calendar', Component: DatesTool },
  { id: 'lorem', title: 'نص Lorem', desc: 'عربي وإنجليزي', icon: 'BookOpen', Component: LoremTool },
  { id: 'palette', title: 'لوحة صورة', desc: 'ألوان سائدة', icon: 'Image', Component: PaletteTool },
  { id: 'markdown', title: 'Markdown آمن', desc: 'معاينة HTML حية', icon: 'FileText', Component: MarkdownTool },
  { id: 'decision', title: 'اختيار عشوائي', desc: 'خلط ونرد', icon: 'Sparkles', Component: DecisionTool },
  { id: 'roman', title: 'أرقام رومانية', desc: 'عربي ↔ روماني', icon: 'Type', Component: RomanTool },
  { id: 'morse', title: 'شفرة مورس', desc: 'نص ↔ نقاط وشرطات', icon: 'Radio', Component: MorseTool },
  { id: 'caesar', title: 'شفرة سيزار', desc: 'إزاحة وفك تشفير', icon: 'Lock', Component: CaesarTool },
  { id: 'base-convert', title: 'محول الأساس العددي', desc: 'ثنائي/ثماني/عشري/16', icon: 'Code2', Component: BaseConvertTool },
  { id: 'countdown', title: 'عدّاد تنازلي', desc: 'ساعات ودقائق وثوانٍ', icon: 'Clock', Component: CountdownTool },
  { id: 'bmi', title: 'حاسبة BMI', desc: 'مؤشر كتلة الجسم', icon: 'Heart', Component: BmiTool },
  { id: 'percent', title: 'حاسبة النسب', desc: 'نسبة وتغير وزيادة', icon: 'Calculator', Component: PercentTool },
  { id: 'bill', title: 'تقسيم الفاتورة', desc: 'بقشيش وأشخاص', icon: 'Wallet', Component: BillTool },
  { id: 'passphrase', title: 'عبارة مرور', desc: 'كلمات سهلة الحفظ', icon: 'Key', Component: PassphraseTool },
  { id: 'base32', title: 'Base32', desc: 'ترميز UTF-8', icon: 'FileCode2', Component: Base32Tool },
  { id: 'jsonpath', title: 'مسار JSON', desc: 'استخراج قيمة بمسار', icon: 'Search', Component: JsonPathTool },
  { id: 'csvstats', title: 'إحصائيات CSV', desc: 'متوسط وأعلى وأدنى', icon: 'BarChart3', Component: CsvStatsTool },
  { id: 'fakedata', title: 'بيانات وهمية', desc: 'صفوف اختبار عربية', icon: 'Users', Component: FakeDataTool },
  { id: 'palette-gen', title: 'لوحات ألوان', desc: 'تناسق لوني فوري', icon: 'Palette', Component: PaletteGenTool },
  { id: 'sharelinks', title: 'روابط مشاركة', desc: 'واتساب وبريد جاهزة', icon: 'Send', Component: ShareLinksTool },
]

export default function PlatformToolkit() {
  const { pushToast } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTool = searchParams.get('tool')
  const [selected, setSelected] = useState(() => TOOL_DEFS.some((t) => t.id === initialTool) ? initialTool : TOOL_DEFS[0].id)
  const [query, setQuery] = useState('')

  useEffect(() => {
    const tool = searchParams.get('tool')
    if (tool && TOOL_DEFS.some((t) => t.id === tool)) setSelected(tool)
  }, [searchParams])

  const filtered = TOOL_DEFS.filter((tool) => {
    const q = query.trim().toLowerCase()
    return !q || `${tool.title} ${tool.desc} ${tool.id}`.toLowerCase().includes(q)
  })
  const Active = TOOL_DEFS.find((t) => t.id === selected)?.Component || TOOL_DEFS[0].Component

  const selectTool = (id) => {
    setSelected(id)
    setSearchParams({ tool: id }, { preventScroll: true })
  }

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+34px)]">
        <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] mb-3 anim-fade-up">
          <div className="absolute inset-0 bg-gradient-to-bl from-emerald-500/[0.14] via-transparent to-indigo-500/[0.10]" />
          <div className="relative p-4 md:p-5 flex flex-wrap items-center gap-3">
            <span className="w-11 h-11 rounded-2xl grad-primary flex items-center justify-center shrink-0"><Icon name="Wrench" size={20} className="text-white" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] tracking-widest text-emerald-300/80 font-bold uppercase">Platform Toolkit</p>
              <h1 className="text-lg md:text-2xl font-extrabold text-white leading-tight mt-0.5">صندوق أدوات المنصة</h1>
              <p className="text-[11.5px] text-slate-300/90 mt-1 leading-relaxed">35 أداة عملية تعمل محلياً على جهازك دون إرسال بياناتك إلى خادم — نصوص وتطوير وتحويلات ومالية وألوان وصور وشفرات.</p>
            </div>
            <span className="chip shrink-0 border-emerald-300/30 bg-emerald-400/10 text-emerald-100">35 أداة · بلا مفاتيح</span>
          </div>
        </section>

        <div className="grid lg:grid-cols-[290px_minmax(0,1fr)] gap-3 items-start">
          <aside className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3 lg:sticky lg:top-3" aria-label="قائمة الأدوات">
            <label className="field flex items-center gap-1.5 px-2 py-1.5 rounded-lg mb-2">
              <Icon name="Search" size={12} className="text-slate-500 shrink-0" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث في الأدوات…" className="bg-transparent outline-none flex-1 text-[11px]" aria-label="بحث في الأدوات" />
              {query ? <button type="button" onClick={() => setQuery('')} aria-label="مسح بحث الأدوات"><Icon name="X" size={12} /></button> : null}
            </label>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5 max-h-[62vh] overflow-y-auto scroll-thin pe-0.5" role="listbox" aria-label="اختر أداة">
              {filtered.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  role="option"
                  aria-selected={selected === tool.id}
                  onClick={() => selectTool(tool.id)}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-right transition ${selected === tool.id ? 'border-emerald-400/40 bg-emerald-500/[0.12] text-white' : 'border-white/[0.06] bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'}`}
                >
                  <Icon name={tool.icon} size={14} className={selected === tool.icon ? '' : selected === tool.id ? 'text-emerald-200' : 'text-slate-500'} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-bold truncate">{tool.title}</span>
                    <span className="block text-[9px] text-slate-500 truncate" dir="auto">{tool.desc}</span>
                  </span>
                </button>
              ))}
            </div>
            {!filtered.length ? <p className="text-center text-[11px] text-slate-500 py-6">لا أدوات تطابق البحث.</p> : null}
            <p className="text-[9px] text-slate-500 leading-relaxed mt-2">كل الأدوات تعمل في متصفحك. كلمات المرور والبصمات والصور المحلية لا تغادر جهازك.</p>
          </aside>

          <Active pushToast={pushToast} />
        </div>
      </div>
    </div>
  )
}
