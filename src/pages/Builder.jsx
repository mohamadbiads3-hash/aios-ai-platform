/**
 * منشئ التطبيقات — النسخة الرابعة (2026-12-18): حُذفت النسخة الثالثة بالكامل
 * وأُعيد بناء الواجهة من الصفر بتصميم استوديو عالمي (نمط Lovable/Bolt):
 *  - رئيسة ببطل مركزي وبوابة إنشاء فاخرة (توهج محيطي، تدرجات منصة AIOS)،
 *    قوالب فورية، أفكار جاهزة، وشبكة مشاريع ببطاقات مصقولة.
 *  - مساحة عمل ثلاثية اللوحات (محادثة | ملفات | معاينة) بهويات بصرية متمايزة
 *    وتبديل جوال سفلي، وشريط علوي نظيف باسم المشروع وحالة الحفظ والإجراءات.
 *  - محرر يدعم مفتاح Tab، وشرائح اقتراح سريعة في المحادثة الفارغة،
 *    وحواشي ملفات على فقاعات المساعد، وإطار معاينة بمستويات جهاز حقيقية.
 *
 * المحرك والبيانات لم يتغيرا عمدًا (هما المثبتان حيًّا):
 *  - البروتوكول كاملًا من lib/builder-protocol (تحليل/دمج/بوابات/قوالب/حزم).
 *  - الحفظ في db مجموعة projects بنفس الشكل ({title, files, messages, html,
 *    snapshots}) فتبقى المشاريع القديمة ولوحة القيادة والاستيراد عاملة.
 *  - تخزين معاينة معزول لكل مشروع، بناء بالدفعات أو سريع، إصلاح تلقائي واحد،
 *    لقطات قبل كل تعديل، تحذيرات كاملة وزر إصلاح.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import Markdown from '../components/Markdown'
import LoginRequiredModal from '../components/LoginRequiredModal'
import { useApp } from '../hooks/useAppState'
import { db } from '../lib/db'
import { ollamaChat, cloudChat, keyedCloudChat, webLookup } from '../engine'
import { saveTextFile, saveBlobFile } from '../fileExport'
import { fetchUrlText } from '../weblive'
import { needsFreshInfo } from '../capabilities'
import { parseFiles, composeHtml, mergeProjectFiles, validateProjectFiles, sanitizeFileName, findIncompleteFiles, extendedQualityGate, buildDeploymentBundle, ensureSeoPwaFiles, BUILDER_TEMPLATES, generateDesignTokens, DESIGN_PALETTES, inferProjectStructure, professionalBuildInstructions } from '../lib/builder-protocol'

export { parseFiles, composeHtml, mergeProjectFiles }

const SYSTEM = `أنت مهندس واجهات أمامية محترف في استوديو بناء تطبيقات. حوّل طلب المستخدم إلى تطبيق ويب عامل بالكامل وجاهز للاستخدام فورًا.

قواعد الإخراج الصارمة:
1) أخرج كل ملف داخل وسم بالشكل الحرفي:
<<<FILE name="index.html">>>
... محتوى الملف كاملًا ...
<<<END>>>
2) في المشروع الجديد ___ابدأ بـ index.html___ ثم style.css و app.js عند الحاجة، واربطهما بمسارات نسبية عادية: <link rel="stylesheet" href="style.css"> و <script src="app.js"></script>.
3) عند تعديل مشروع قائم: أخرج فقط الملفات المتغيرة كاملةً بنفس أسمائها، ولا تعِد إنشاء ما لم يتغير، ولا تحذف أي ملف إلا إذا طُلب صراحة.
4) HTML وCSS وJavaScript عادي فقط (يمكن Tailwind CDN أو خطوط Google Fonts). لا npm ولا Vite ولا JSX.
5) كل زر ونموذج يجب أن يعمل فعليًا بمعالج حقيقي يغيّر الحالة أو يعرض نتيجة. تحقق من المدخلات، واعرض حالات التحميل والفراغ والخطأ والنجاح داخل واجهة التطبيق. ممنوع alert/confirm/prompt وممنوع onclick المضمّن: اربط الأحداث بـ addEventListener في JavaScript.
6) لا بيانات وهمية على أنها حقيقية. ابدأ فارغًا واجعل المستخدم يدخل بياناته، واحفظها في localStorage تحت مفتاح واحد ثابت واستعدها عند الفتح. لا تخترع مفاتيح API أو عناوين خوادم؛ وإن طُلب اتصال خارجي فابنِ شاشة إعدادات داخل التطبيق (عنوان + مفتاح مستخدم في localStorage + زر اختبار اتصال) واجعل التطبيق يعمل محليًا عند غيابه.
7) صمّم هوية بصرية أصلية متقنة: متغيرات CSS في :root، هرمية واضحة، مسافات مدروسة، تجاوب كامل مع الهاتف، أهداف لمس ≥44px، حالات hover/focus-visible/disabled، تباين AA، واحترام prefers-reduced-motion. تجنّب القوالب العامة والتدرجات البنفسجية الافتراضية.
8) قبل إخراج أي ملف تحقق ذهنيًا: كل معرّف في JavaScript موجود في HTML، كل دالة معرّفة قبل استدعائها عند التهيئة، وكل نموذج له معالج submit واحد يقرأ القيم بالمعرّفات نفسها. لا صور من خدمات placeholder: ولّد الرسوم بـ CSS أو SVG مضمّن.
9) اكتب كل ملف كاملًا بلا اختصار وبلا "..." وبلا تعليقات من نوع "بقية الكود". لا تكتب أي نص قبل أول وسم ملف، وبعد آخر ملف اشرح باختصار (50 كلمة كحد أقصى) ما أُنشئ وحدود التطبيق.`

const PER_FILE_SYSTEM = `أنت مهندس واجهات أمامية محترف. مهمتك في هذه الخطوة: إنشاء ملف واحد فقط من مشروع قيد البناء، واسمه سيُذكر في طلب المستخدم.
قواعد صارمة:
1) أخرج الملف فقط داخل وسم واحد بالشكل الحرفي: <<<FILE name="FILE_NAME">>> ثم المحتوى كاملًا ثم <<<END>>> — بلا أي نص قبل الوسم أو بعده، وبلا شرح.
2) اكتب الملف كاملًا بلا اختصار وبلا "..." وبلا بقية كود معلقة. أغلق كل الوسوم والأقواس.
3) HTML/CSS/JavaScript عادي فقط (Tailwind CDN وGoogle Fonts مسموحان). ممنوع alert/confirm/prompt وممنوع onclick المضمّن: addEventListener فقط.
4) كل زر ونموذج يعمل فعليًا، تحقق من المدخلات، وحالات فراغ/خطأ/نجاح داخل الواجهة. لا بيانات وهمية على أنها حقيقية؛ ابدأ فارغًا واحفظ في localStorage تحت مفتاح واحد ثابت.
5) إن كان الملف index.html فاربط style.css و app.js بمسارات نسبية عادية إن وُجدا في خطة المشروع. إن كان ملف JS فاجعل كل getElementById مطابقًا لمعرّفات index.html المرفقة في السياق، وإن كان CSS فالتزم بكلاسات index.html نفسها.
6) تصميم أصيل متقن ومتجاوب مع الهاتف، متغيرات CSS في :root عند كتابة CSS، أهداف لمس ≥44px، تباين AA.`

const FILELIST_SYSTEM = `أنت مخطط تطبيقات ويب. مهمتك: تحويل طلب المستخدم إلى قائمة ملفات المشروع فقط — بلا كود وبلا شرح.
أخرج كل اسم ملف في سطر مستقل بصيغة: NAME: index.html
القواعد: index.html أولًا دائمًا. ملفات عادية فقط (index.html, style.css, app.js, وملفات أخرى عند الحاجة القصوى كـ data.json أو logo.svg). بين 2 و6 ملفات. لا تكرر اسمًا.`

/** عقد التصميم الموحّد: رموز CSS من لوحات البروتوكول تُلزم كل ملفات المشروع بهوية واحدة في كل من الوضعين. */
function designContractText(paletteId) {
  try {
    const t = generateDesignTokens(paletteId || 'emerald')
    return `\n\n[عقد التصميم الموحّد للمشروع — طبّق هذه الرموز حرفيًا في كل الملفات، ولا تخترع ألوانًا خارجها]\n${t.css}\nاستخدم متغيرات --bg و--surface و--primary و--accent و--text و--muted وكلاسات .card و.btn-primary و.btn-ghost كما هي، وأضف عليها عند الحاجة دون تغيير قيمها.`
  } catch { return '' }
}

/** خادم محلي صفري الاعتماديات يُضمَّن في حزمة ZIP: يقدّم الملفات ويستقبل POST /api/data لحفظه في data.json. */
const SERVER_JS = [
  'const http = require("http");',
  'const fs = require("fs");',
  'const path = require("path");',
  'const PORT = process.env.PORT || 3000;',
  'const ROOT = __dirname;',
  'const DATA_FILE = path.join(ROOT, "data.json");',
  'const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8" };',
  'function readData() { try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch (e) { return []; } }',
  'function writeData(data) { fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2)); }',
  'function sendJson(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj)); }',
  'const server = http.createServer(function (req, res) {',
  '  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);',
  '  if (urlPath === "/api/data" && req.method === "GET") { sendJson(res, 200, readData()); return; }',
  '  if (urlPath === "/api/data" && req.method === "POST") {',
  '    let body = "";',
  '    req.on("data", function (chunk) { body += chunk; if (body.length > 1048576) req.destroy(); });',
  '    req.on("end", function () {',
  '      let item = {};',
  '      try { item = JSON.parse(body || "{}"); } catch (e) { sendJson(res, 400, { ok: false, error: "invalid json" }); return; }',
  '      const data = readData();',
  '      item._id = Date.now();',
  '      data.push(item);',
  '      writeData(data);',
  '      sendJson(res, 201, { ok: true, item: item });',
  '    });',
  '    return;',
  '  }',
  '  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\\//, "");',
  '  const filePath = path.normalize(path.join(ROOT, rel));',
  '  if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end("Forbidden"); return; }',
  '  fs.readFile(filePath, function (err, content) {',
  '    if (err) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Not Found"); return; }',
  '    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });',
  '    res.end(content);',
  '  });',
  '});',
  'server.listen(PORT, function () { console.log("AIOS app running at http://localhost:" + PORT); });',
  '',
].join('\n')

const IDEAS = [
  { icon: 'Store', title: 'متجر عامل', text: 'ابنِ متجرًا إلكترونيًا عاملًا: إضافة منتجات من الواجهة وحفظها محليًا، بحث فوري، سلة بكميات ومجموع حقيقي، وتأكيد طلب داخل التطبيق.' },
  { icon: 'Calculator', title: 'حاسبة مصاريف', text: 'ابنِ تطبيق متابعة مصاريف: إضافة مصروف بتصنيف وتاريخ، ملخص شهري ومتوسط يومي، وحفظ على الجهاز مع إمكان حذف كل سجل.' },
  { icon: 'FileText', title: 'دفتر ملاحظات', text: 'ابنِ دفتر ملاحظات: إضافة وتعديل وحذف وبحث في الملاحظات، تُحفظ كلها في المتصفح وتعود عند الفتح.' },
  { icon: 'CheckCheck', title: 'قائمة مهام', text: 'ابنِ تطبيق مهام يومية: إضافة وإنجاز وحذف، مع فلاتر (الكل/نشطة/منجزة) وحفظ محلي وعدّاد للمهام المتبقية.' },
  { icon: 'Wrench', title: 'أدوات يومية', text: 'ابنِ حزمة أدوات عاملة: حاسبة كاملة، محوّل وحدات صحيح (طول ووزن وحرارة)، وساعة توقيت بدء/إيقاف/تصفير.' },
  { icon: 'Puzzle', title: 'لعبة بسيطة', text: 'أنشئ لعبة ألغاز مطابقة بطاقات قابلة للعب بالكامل: خلط، تتبع المحاولات والوقت، شاشة فوز، وإعادة لعب — بلوحة المفاتيح واللمس.' },
]

const QUICK_SUGGESTIONS = [
  { label: 'أضف بحثًا فوريًا', text: 'أضف بحثًا فوريًا داخل التطبيق يصفّي النتائج أثناء الكتابة دون إعادة تحميل.' },
  { label: 'صفحة تفاصيل', text: 'أضف صفحة تفاصيل لكل عنصر مع زر عودة وملخص واضح.' },
  { label: 'وضع ليلي واضح', text: 'اجعل الوضع الليلي واضح التبديل من زر ثابت أعلى الشاشة مع حفظ الاختيار.' },
]

function newProjectId() {
  return `proj_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`
}

function deriveTitle(row) {
  if (row?.title) return String(row.title).slice(0, 80)
  const first = (row?.messages || []).find((m) => m.role === 'user' && m.content)
  return first ? String(first.content).slice(0, 60) : 'مشروع بدون عنوان'
}

/* تخزين معاينة خاص بكل مشروع: بيانات تطبيق لا تتسرب لمعاينة آخر */
function previewStorageKey(id) {
  return `aios_builder_preview_storage_${id || 'new'}`
}

function loadPreviewStorage(id) {
  try {
    const raw = localStorage.getItem(previewStorageKey(id))
    const parsed = raw ? JSON.parse(raw) : null
    if (parsed && typeof parsed === 'object') return { local: parsed.local || {}, session: parsed.session || {} }
  } catch { /* يبدأ فارغًا */ }
  return { local: {}, session: {} }
}

/**
 * حقن في معاينة التطبيق المولّد: التقاط أخطاء التشغيل + محاكاة
 * localStorage/sessionStorage داخل iframe المعزول مع إرجاع الكتابات للأب
 * لتُثبَّت تحت مفتاح المشروع الحالي.
 */
function withPreviewShim(html, channel, seed) {
  if (!html || !channel) return html || ''
  const shim =
    '<scr' + 'ipt>(function(){var CH=' + JSON.stringify(channel) + ',SEED=' + JSON.stringify(seed || { local: {}, session: {} }).replace(/</g, '\\u003c') + ';' +
    'function post(o){try{parent.postMessage(Object.assign({__bpreview:1,channel:CH},o),"*")}catch(e){}}' +
    'window.addEventListener("error",function(e){post({kind:"error",level:"error",text:String((e&&e.message)||"خطأ")})});' +
    'window.addEventListener("unhandledrejection",function(e){post({kind:"error",level:"error",text:String(e&&e.reason||"خطأ غير معالج")})});' +
    'var ce=window.console&&console.error;if(ce){console.error=function(){try{post({kind:"error",level:"error",text:Array.prototype.map.call(arguments,function(x){return typeof x==="string"?x:String(x)}).join(" ")})}catch(e){}return ce.apply(console,arguments)}}' +
    'function mk(area,init){var d={};Object.keys(init||{}).forEach(function(k){d[k]=String(init[k])});return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){k=String(k);v=String(v);d[k]=v;post({kind:"storage",area:area,op:"set",key:k,value:v})},removeItem:function(k){k=String(k);delete d[k];post({kind:"storage",area:area,op:"remove",key:k})},clear:function(){Object.keys(d).forEach(function(k){delete d[k]});post({kind:"storage",area:area,op:"clear"})},key:function(i){var ks=Object.keys(d);return i<ks.length?ks[i]:null},get length(){return Object.keys(d).length}}}' +
    'function ok(which){try{var s=which==="local"?window.localStorage:window.sessionStorage;var t="__aios_probe__";s.setItem(t,"1");s.removeItem(t);return true}catch(e){return false}}' +
    'try{if(!ok("local"))Object.defineProperty(window,"localStorage",{value:mk("local",SEED.local),configurable:true})}catch(e){}' +
    'try{if(!ok("session"))Object.defineProperty(window,"sessionStorage",{value:mk("session",SEED.session),configurable:true})}catch(e){}' +
    '})();</scr' + 'ipt>'
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => `${m}\n${shim}`)
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}\n${shim}`)
  const doctype = html.match(/^\s*<!doctype[^>]*>/i)
  if (doctype) return `${doctype[0]}\n${shim}${html.slice(doctype[0].length)}`
  return `${shim}\n${html}`
}

function appTitleFromFiles(files) {
  const idx = (files || []).find((f) => /^index\.html?$/i.test(f.name))
  const m = idx?.content?.match(/<title[^>]*>([^<]{2,60})<\/title>/i)
  return m ? m[1].trim() : ''
}

/** نص رسالة المساعد للعرض: بلا وسوم الملفات، مع إبقاء الشرح القصير بعدها. */
function displayContent(content) {
  return String(content || '')
    .replace(/<<<FILE\s+name="[^"]+"\s*>>>[\s\S]*?(?=<<<FILE\s+name=|<<<END>>>|$)/g, '')
    .replace(/<<<END>>>/g, '')
    .trim()
}

function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(diff) || diff < 0) return ''
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'الآن'
  if (min < 60) return `منذ ${min} دقيقة`
  const h = Math.floor(min / 60)
  if (h < 24) return h === 1 ? 'منذ ساعة' : `منذ ${h} ساعة`
  const d = Math.floor(h / 24)
  return d === 1 ? 'منذ يوم' : `منذ ${d} أيام`
}

function clockTime(iso) {
  try { return new Date(iso).toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}

export default function Builder() {
  const { settings, pushToast, recordActivity, user } = useApp()
  const navigate = useNavigate()

  const [view, setView] = useState('home')
  const [projects, setProjects] = useState([])
  const [projectsLoaded, setProjectsLoaded] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [homePrompt, setHomePrompt] = useState('')
  const [buildMode, setBuildMode] = useState('batched')
  const [paletteId, setPaletteId] = useState('emerald')
  const [autoFix, setAutoFix] = useState(true)

  const [projectId, setProjectId] = useState(null)
  const [title, setTitle] = useState('')
  const [messages, setMessages] = useState([])
  const [files, setFiles] = useState([])
  const [activeFile, setActiveFile] = useState('')
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [buildStatus, setBuildStatus] = useState('')
  const [saveState, setSaveState] = useState('')
  const [previewKey, setPreviewKey] = useState(0)
  const [device, setDevice] = useState('full')
  const [consoleLines, setConsoleLines] = useState([])
  const [incomplete, setIncomplete] = useState([])
  const [snapshots, setSnapshots] = useState([])
  const [showSnapshots, setShowSnapshots] = useState(false)
  const [mobileTab, setMobileTab] = useState('chat')
  const [loginOpen, setLoginOpen] = useState(false)
  const [addingFile, setAddingFile] = useState(false)
  const [newFileName, setNewFileName] = useState('')
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')

  const projectIdRef = useRef(null)
  const titleRef = useRef('')
  const filesRef = useRef([])
  const messagesRef = useRef([])
  const snapshotsRef = useRef([])
  snapshotsRef.current = snapshots
  const busyRef = useRef(false)
  const abortRef = useRef(null)
  const saveTimerRef = useRef(null)
  const saveQueueRef = useRef(Promise.resolve())
  const lastLiveParseRef = useRef(0)
  const chatEndRef = useRef(null)
  const previewFrameRef = useRef(null)
  const importInputRef = useRef(null)
  const editorRef = useRef(null)
  const gutterRef = useRef(null)
  const droppedHandledRef = useRef(false)
  const previewStorageRef = useRef(null)
  if (!previewStorageRef.current) previewStorageRef.current = loadPreviewStorage(null)

  const setFilesBoth = (next) => { filesRef.current = next; setFiles(next) }
  const setMessagesBoth = (next) => { messagesRef.current = next; setMessages(next) }

  const persistPreviewStorage = useCallback(() => {
    try { localStorage.setItem(previewStorageKey(projectIdRef.current), JSON.stringify(previewStorageRef.current)) } catch { /* امتلأت المساحة */ }
  }, [])

  const html = useMemo(() => composeHtml(files), [files])
  /* تأخير تحديث المعاينة 450ms: بدون هذا كانت كل ضغطة مفتاح في المحرر
     تعيد تحميل إطار المعاينة فتفقد التطبيقات حالتها العابرة وتومض الشاشة. */
  const [previewHtml, setPreviewHtml] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setPreviewHtml(html), 450)
    return () => clearTimeout(t)
  }, [html])
  const previewChannel = useMemo(() => `bprev_${projectId || 'new'}_${previewKey}`, [projectId, previewKey])
  const previewDoc = useMemo(
    () => withPreviewShim(previewHtml, previewChannel, previewStorageRef.current),
    [previewHtml, previewChannel],
  )
  const warnings = useMemo(() => (files.length ? validateProjectFiles(files, html) : []), [files, html])
  const gate = useMemo(() => {
    if (!files.length) return null
    try { return extendedQualityGate(files, html) } catch { return null }
  }, [files, html])
  const currentFile = files.find((f) => f.name === activeFile) || files[0] || null
  const runtimeErrors = useMemo(() => consoleLines.filter((c) => c.level === 'error'), [consoleLines])
  const lineCount = useMemo(() => (currentFile ? currentFile.content.split('\n').length : 0), [currentFile])

  /* ── المشاريع ── */
  const refreshProjects = useCallback(async () => {
    try {
      const rows = await db.select('projects', {}, { order: '-updatedAt', limit: 100 })
      setProjects((rows || []).map((row) => ({
        id: row.id,
        title: deriveTitle(row),
        updatedAt: row.updatedAt || row.createdAt || '',
        fileCount: Array.isArray(row.files) ? row.files.length : 0,
        snapshotCount: Array.isArray(row.snapshots) ? row.snapshots.length : 0,
        snippet: ((row.messages || []).find((m) => m.role === 'user')?.content || '').slice(0, 120),
      })))
    } catch { /* تبقى القائمة كما هي عند تعذر القراءة */ }
    setProjectsLoaded(true)
  }, [])

  useEffect(() => { refreshProjects() }, [refreshProjects])

  /* ── الحفظ التلقائي ── */
  const saveNow = useCallback(async () => {
    const id = projectIdRef.current
    if (!id) return
    const currentFiles = filesRef.current
    const payload = {
      title: titleRef.current || 'مشروع جديد',
      files: currentFiles.map((f) => ({ name: f.name, content: String(f.content || '') })),
      messages: messagesRef.current.slice(-30).map((m) => ({
        id: m.id, role: m.role, content: String(m.content || '').slice(0, 20000),
      })),
      snapshots: snapshotsRef.current.slice(0, 5).map((s) => ({
        id: s.id, at: s.at, label: s.label,
        files: (s.files || []).map((f) => ({ name: f.name, content: String(f.content || '').slice(0, 200000) })),
      })),
      html: composeHtml(currentFiles),
      target: 'web',
      updatedAt: new Date().toISOString(),
    }
    setSaveState('saving')
    try {
      await db.upsert('projects', payload, id)
      setSaveState('saved')
    } catch {
      setSaveState('error')
    }
  }, [])

  const scheduleSave = useCallback(() => {
    if (!projectIdRef.current) return
    setSaveState('pending')
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => { saveQueueRef.current = saveQueueRef.current.then(saveNow, saveNow) }, 600)
  }, [saveNow])

  useEffect(() => {
    if (view !== 'work' || !projectId) return
    scheduleSave()
  }, [files, messages, title, snapshots, view, projectId, scheduleSave])

  const flushSave = useCallback(async () => {
    clearTimeout(saveTimerRef.current)
    await saveQueueRef.current.catch(() => {})
    await saveNow()
  }, [saveNow])

  useEffect(() => () => { clearTimeout(saveTimerRef.current); try { abortRef.current?.abort() } catch { /* ignore */ } }, [])

  /* ── اللقطات ── */
  const pushSnapshot = (label) => {
    if (!filesRef.current.length) return
    const snap = {
      id: `s_${Date.now()}`,
      at: new Date().toISOString(),
      label: String(label || 'نسخة يدوية').slice(0, 60),
      files: filesRef.current.map((f) => ({ name: f.name, content: f.content })),
    }
    setSnapshots((prev) => [snap, ...prev].slice(0, 5))
  }

  const restoreSnapshot = (snap) => {
    pushSnapshot('قبل الاستعادة')
    const restored = (snap.files || []).map((f) => ({ name: f.name, content: f.content || '' }))
    setFilesBoth(restored)
    setActiveFile(restored[0]?.name || '')
    setPreviewKey((k) => k + 1)
    setShowSnapshots(false)
    pushToast(`استُعيدت نسخة «${snap.label}»`, 'ok')
  }

  /* ── فتح / إنشاء / حذف / تسمية ── */
  const resetWorkspace = () => {
    setFilesBoth([])
    setPreviewHtml('')
    setMessagesBoth([])
    setSnapshots([])
    setActiveFile('')
    setInput('')
    setConsoleLines([])
    setIncomplete([])
    setSaveState('')
    setDevice('full')
    setShowSnapshots(false)
  }

  const createProject = async ({ prompt = '', importedFiles = null, quiet = false } = {}) => {
    if (busyRef.current) return null
    await flushSave()
    clearTimeout(saveTimerRef.current)
    const id = newProjectId()
    projectIdRef.current = id
    setProjectId(id)
    previewStorageRef.current = loadPreviewStorage(id)
    resetWorkspace()
    const initialTitle = (prompt || importedFiles?.[0]?.name || 'مشروع جديد').trim().slice(0, 60) || 'مشروع جديد'
    titleRef.current = initialTitle
    setTitle(initialTitle)
    setView('work')
    setMobileTab(importedFiles ? 'files' : 'chat')
    if (importedFiles?.length) {
      setFilesBoth(importedFiles)
      setActiveFile(importedFiles[0].name)
      setMessagesBoth([{ id: `m_${Date.now()}`, role: 'assistant', content: `استُوردت ${importedFiles.length} ملفًا. عدّل أي ملف يدويًا، أو اطلب مني تطويره من الأسفل.`, fileCount: importedFiles.length }])
    }
    setPreviewKey((k) => k + 1)
    try {
      await db.upsert('projects', {
        title: initialTitle,
        files: importedFiles || [],
        messages: importedFiles ? messagesRef.current : [],
        snapshots: [],
        html: importedFiles ? composeHtml(importedFiles) : '',
        target: 'web',
        updatedAt: new Date().toISOString(),
      }, id)
      if (!quiet) setSaveState('saved')
    } catch { setSaveState('error') }
    refreshProjects()
    return id
  }

  /* قوالب مجرّبة من البروتوكول: تُنشأ فورًا بلا نموذج وبلا تسجيل دخول،
     ثم يخصّصها المستخدم بالمحادثة إن أراد. */
  const createFromTemplate = async (tpl) => {
    if (busyRef.current) return
    let tplFiles = []
    try { tplFiles = tpl.files() } catch { pushToast('تعذّر تحميل القالب', 'error'); return }
    if (!tplFiles?.length) { pushToast('القالب فارغ', 'error'); return }
    const id = await createProject({ prompt: tpl.label, quiet: true })
    if (!id) return
    setFilesBoth(tplFiles)
    setActiveFile(tplFiles[0]?.name || '')
    setMessagesBoth([{ id: `m_${Date.now()}`, role: 'assistant', content: `تم إنشاء «${tpl.label}» من قالب مجرّب جاهز فورًا — ${tpl.desc}. كل زر يعمل فعليًا والبيانات تُحفظ على جهازك. عدّل أي ملف يدويًا، أو اطلب تخصيصه من الأسفل (الألوان، اسم النشاط، أقسام جديدة…).`, fileCount: tplFiles.length }])
    setMobileTab('preview')
    setPreviewKey((k) => k + 1)
    await saveNow()
    refreshProjects()
    pushToast(`أُنشئ «${tpl.label}» — ${tplFiles.length} ملفات جاهزة`, 'ok')
  }

  const openProject = async (id) => {
    if (busyRef.current) return
    await flushSave()
    clearTimeout(saveTimerRef.current)
    projectIdRef.current = id
    setProjectId(id)
    previewStorageRef.current = loadPreviewStorage(id)
    resetWorkspace()
    setView('work')
    setMobileTab('chat')
    setPreviewKey((k) => k + 1)
    try {
      const row = await db.get('projects', id)
      if (row) {
        const t = deriveTitle(row)
        titleRef.current = t
        setTitle(t)
        setMessagesBoth(Array.isArray(row.messages) ? row.messages : [])
        if (Array.isArray(row.snapshots)) setSnapshots(row.snapshots.slice(0, 5))
        if (Array.isArray(row.files) && row.files.length) {
          const restored = row.files.map((f) => ({ name: f.name, content: f.content || '' }))
          setFilesBoth(restored)
          setActiveFile(restored[0].name)
        } else if (row.html) {
          setFilesBoth([{ name: 'index.html', content: row.html }])
          setActiveFile('index.html')
        }
      }
      setSaveState('saved')
    } catch {
      pushToast('تعذّر فتح المشروع — تحقق من الاتصال وحاول مجددًا', 'error')
    }
  }

  const goHome = async () => {
    const currentId = projectIdRef.current
    if (currentId && !filesRef.current.length && !messagesRef.current.length) {
      /* مشروع فارغ لم يُبنَ فيه شيء: احذفه بدل تركه مسودة يتيمة في القائمة */
      clearTimeout(saveTimerRef.current)
      try { await db.delete('projects', currentId) } catch { /* ignore */ }
    } else {
      await flushSave()
    }
    projectIdRef.current = null
    setProjectId(null)
    resetWorkspace()
    setView('home')
    refreshProjects()
  }

  const deleteProject = async (id) => {
    const p = projects.find((x) => x.id === id)
    if (!window.confirm(`حذف مشروع «${p?.title || 'بدون عنوان'}» نهائيًا؟`)) return
    try { await db.delete('projects', id) } catch { /* تحديث القائمة يعكس الواقع */ }
    try { localStorage.removeItem(previewStorageKey(id)) } catch { /* ignore */ }
    setProjects((prev) => prev.filter((x) => x.id !== id))
    if (id === projectIdRef.current) {
      projectIdRef.current = null
      setProjectId(null)
      resetWorkspace()
      setView('home')
    }
    pushToast('حُذف المشروع', 'ok')
    refreshProjects()
  }

  const renameProject = async (id, value) => {
    const clean = String(value || '').trim().slice(0, 80)
    setRenamingId(null)
    if (!clean) return
    try { await db.update('projects', id, { title: clean }) } catch { /* الحفظ التلقائي سيحملها لاحقًا */ }
    if (id === projectIdRef.current) { titleRef.current = clean; setTitle(clean) }
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, title: clean } : p)))
  }

  /* ملف نُصّي أُسقط على التطبيق (من App.jsx): افتحه في مشروع جديد جاهز للتعديل */
  useEffect(() => {
    if (droppedHandledRef.current) return
    droppedHandledRef.current = true
    try {
      const raw = sessionStorage.getItem('aios_dropped_text')
      if (!raw) return
      sessionStorage.removeItem('aios_dropped_text')
      const { name, text } = JSON.parse(raw)
      const safeName = sanitizeFileName(name) || 'dropped.txt'
      createProject({ importedFiles: [{ name: safeName, content: String(text || '') }], quiet: true })
      pushToast(`استُورد الملف المسقط: ${safeName}`, 'ok')
    } catch { /* تجاهل */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ── التقاط أخطاء المعاينة وكتابات التخزين (لمشروع واحد نشط فقط) ── */
  useEffect(() => {
    const onMessage = (e) => {
      const d = e.data
      if (!d || typeof d !== 'object' || d.__bpreview !== 1 || d.channel !== previewChannel) return
      if (!previewFrameRef.current || e.source !== previewFrameRef.current.contentWindow) return
      if (d.kind === 'storage') {
        const store = previewStorageRef.current
        if (d.area !== 'local' && d.area !== 'session') return
        if (d.op === 'clear') store[d.area] = {}
        else if (typeof d.key === 'string' && d.key.length <= 300) {
          if (d.op === 'set' && typeof d.value === 'string' && d.value.length <= 250000) store[d.area][d.key] = d.value
          else if (d.op === 'remove') delete store[d.area][d.key]
        }
        persistPreviewStorage()
        return
      }
      if (d.kind !== 'error' || typeof d.text !== 'string') return
      const line = { id: `c_${Date.now()}_${Math.random().toString(16).slice(2)}`, level: 'error', text: d.text.slice(0, 400) }
      setConsoleLines((prev) => (prev.some((x) => x.text === line.text) ? prev : [...prev.slice(-39), line]))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [previewChannel, persistPreviewStorage])

  /* تمرير المحادثة لآخر رسالة */
  useEffect(() => {
    const el = chatEndRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, busy, buildStatus])

  /* ── طبقة النموذج الموحدة (محلي / سحابي بمفتاح / سحابي) ── */
  const askModel = async ({ system, messages: msgs, signal, onPiece }) => {
    let streamed = ''
    const collect = (piece) => { streamed += piece; onPiece?.(piece) }
    let text = ''
    if (settings.provider === 'local') {
      await ollamaChat({
        model: settings.localModel,
        messages: [{ role: 'system', content: system }, ...msgs],
        temperature: Math.min(Number(settings.temperature ?? 0.7), 0.8),
        numCtx: Math.max(Number(settings.numCtx) || 8192, 32768),
        numPredict: -1,
        signal,
        onToken: collect,
      })
      text = streamed
    } else if (settings.provider === 'cloudkey') {
      text = await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system, messages: msgs, signal, onToken: collect })
    } else {
      text = await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system, messages: msgs, profile: settings.cloudProfile, signal, onToken: collect })
    }
    return streamed || text || ''
  }

  /* بحث مرجعي قبل البناء: روابط في الطلب أولًا، ثم معلومات حديثة عند الحاجة */
  const gatherResearch = async (prompt, controller) => {
    let notes = ''
    const urls = []
    for (const found of prompt.match(/https?:\/\/[^\s<>"')]+/g) || []) {
      const clean = found.replace(/[.,;:!?)\]]+$/, '')
      if (clean && !urls.includes(clean)) urls.push(clean)
      if (urls.length >= 2) break
    }
    for (const url of urls) {
      if (controller.signal.aborted) break
      setBuildStatus('أجلب محتوى الرابط المرجعي…')
      try {
        const fetched = await fetchUrlText(url, { signal: controller.signal })
        if (fetched?.notes) notes += `--- رابط مرجعي: ${fetched.title || url} (${url}) ---\n${fetched.notes}\n\n`
      } catch { /* جرّب التالي */ }
    }
    if (!notes && needsFreshInfo(prompt) && !controller.signal.aborted) {
      setBuildStatus('أبحث في الويب عن معلومات موثقة…')
      try {
        const found = await webLookup(prompt, { signal: controller.signal })
        if (found?.notes) notes = found.notes
      } catch { /* البحث اختياري */ }
    }
    return notes.slice(0, 16000)
  }

  const applyParsed = (text, { baseFiles, preserve, force }) => {
    const parsedAll = parseFiles(text)
    const parsed = (force ? parsedAll : parsedAll.filter((f) => f.complete)).map((f) => ({ name: f.name, content: f.content }))
    if (!parsed.length) return 0
    const next = preserve ? mergeProjectFiles(baseFiles, parsed) : parsed
    setFilesBoth(next)
    setActiveFile((cur) => (cur && next.some((f) => f.name === cur) ? cur : next[0]?.name || ''))
    return parsed.length
  }

  const finishAssistant = (assistantId, patch) => {
    setMessagesBoth(messagesRef.current.map((m) => (m.id === assistantId ? { ...m, streaming: false, ...patch } : m)))
  }

  const maybeRetitle = (builtFiles) => {
    const htmlTitle = appTitleFromFiles(builtFiles)
    if (htmlTitle && titleRef.current === 'مشروع جديد') { titleRef.current = htmlTitle.slice(0, 60); setTitle(titleRef.current) }
  }

  /* ── بناء بمرور واحد (تعديلات المشاريع القائمة + الوضع السريع) ── */
  const runSingle = async (prompt, research, controller, preserve, opts = {}) => {
    const assistantId = `a_${Date.now()}`
    const baseFiles = filesRef.current.map((f) => ({ name: f.name, content: f.content }))
    const history = messagesRef.current.filter((m) => m.content?.trim()).slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.role === 'user' ? m.content : displayContent(m.content).slice(0, 1500),
    }))
    if (preserve && baseFiles.length) pushSnapshot(`قبل: ${prompt.slice(0, 40)}`)
    setMessagesBoth([...messagesRef.current, { id: `u_${Date.now()}`, role: 'user', content: prompt }, { id: assistantId, role: 'assistant', content: '', streaming: true }])
    setInput('')
    setHomePrompt('')
    setConsoleLines([])
    setIncomplete([])
    setMobileTab('preview')
    lastLiveParseRef.current = 0
    setBuildStatus('النموذج يكتب الملفات…')

    let fileContext = ''
    if (preserve) {
      fileContext = `\n\n[المشروع الحالي — عدّل منه بأقل تغيير ممكن وأخرج الملفات المتغيرة فقط كاملة]\n${baseFiles.map((f) => `--- FILE: ${f.name} ---\n${f.content}`).join('\n\n').slice(0, 90000)}`
    }
    const researchBlock = research ? `\n\n[معلومات مرجعية حقيقية من الويب — اعتمد الحقائق والبنية، واذكر مصدرها في شرحك، ولا تنسخ نصوصًا طويلة حرفيًا]\n${research}` : ''
    const structureBlock = preserve ? '' : `\n\n${professionalBuildInstructions(inferProjectStructure(prompt))}`
    const systemPrompt = SYSTEM + designContractText(paletteId) + structureBlock + fileContext + researchBlock
    const modelMessages = preserve ? [{ role: 'user', content: prompt }] : [...history, { role: 'user', content: prompt }]

    try {
      const streamed = await askModel({
        system: systemPrompt,
        messages: modelMessages,
        signal: controller.signal,
        onPiece: (piece) => {
          if (controller.signal.aborted) return
          setMessagesBoth(messagesRef.current.map((m) => (m.id === assistantId ? { ...m, content: (m.content || '') + piece } : m)))
          const now = Date.now()
          if (now - lastLiveParseRef.current > 800) {
            lastLiveParseRef.current = now
            applyParsed(messagesRef.current.find((m) => m.id === assistantId)?.content || '', { baseFiles, preserve, force: false })
          }
        },
      })
      if (controller.signal.aborted) {
        finishAssistant(assistantId, { content: 'أُوقف التوليد قبل اكتماله.' })
        return
      }
      const count = applyParsed(streamed, { baseFiles, preserve, force: true })
      setIncomplete(findIncompleteFiles(streamed))
      if (count) {
        const enhanced = ensureSeoPwaFiles(filesRef.current, { name: titleRef.current || 'تطبيق AIOS' })
        if (enhanced.length !== filesRef.current.length) setFilesBoth(enhanced)
      }
      setPreviewKey((k) => k + 1)
      finishAssistant(assistantId, {
        fileCount: count,
        content: count ? (messagesRef.current.find((m) => m.id === assistantId)?.content || streamed) : (displayContent(streamed) || 'لم يُنتج النموذج أي ملف صالح في هذا الرد — جرّب صياغة الطلب من جديد.'),
      })
      /* حلقة QA تلقائية واحدة: فحص هيكلي + بوابة جودة موسعة، ثم إصلاح تفاضلي
         واحد بأقل تغيير — لا تتكرر أبدًا (isFix) حتى لا تستنزف النموذج. */
      if (count && autoFix && !opts.isFix && !controller.signal.aborted) {
        try {
          const finalFiles = filesRef.current
          const finalHtml = composeHtml(finalFiles)
          const gateNow = extendedQualityGate(finalFiles, finalHtml)
          const issues = [
            ...validateProjectFiles(finalFiles, finalHtml).map((w) => w.text),
            ...findIncompleteFiles(streamed).map((n) => `ملف غير مكتمل: ${n}`),
            ...gateNow.rows.filter((r) => !r.ok).map((r) => `فحص جودة [${r.label}]: ${r.detail}`),
          ].slice(0, 14)
          if (issues.length) {
            setBuildStatus('بوابة الجودة وجدت ملاحظات — جولة إصلاح تلقائية واحدة…')
            await runSingle(`أصلح ملاحظات الفحص التالية بأقل تغيير ممكن دون كسر ما هو سليم، وأخرج الملفات المتأثرة فقط كاملة بوسوم <<<FILE>>>:\n${issues.map((t) => `- ${t}`).join('\n')}`, research, controller, true, { isFix: true })
          }
        } catch { /* الإصلاح التلقائي اختياري ولا يكسر النتيجة */ }
      }
      if (count) {
        maybeRetitle(filesRef.current)
        pushToast(`تم إنشاء/تحديث ${count} ملف — راجع المعاينة`, 'ok')
        recordActivity?.({ title: 'بناء في الاستوديو', area: 'منشئ التطبيقات', status: 'success', detail: `${count} ملف (مرور واحد)` })
        if (window.innerWidth >= 1024) setMobileTab('chat')
      } else {
        pushToast('لم يصل أي ملف من النموذج — أعد المحاولة بطلب أوضح', 'error')
      }
    } catch (err) {
      if (controller.signal.aborted) { finishAssistant(assistantId, { content: 'أُوقف التوليد قبل اكتماله.' }); return }
      const reason = err?.say || err?.hint || err?.message || 'خطأ غير معروف'
      finishAssistant(assistantId, { content: `تعذّر إكمال البناء.\n\n**السبب:** ${reason}` })
      pushToast('فشل التوليد — راجع رسالة الخطأ في المحادثة', 'error')
    }
  }

  /* ── بناء بالدفعات: خطة ملفات ثم ملف لكل طلب — يمنع بتر التطبيقات الكبيرة ── */
  const runBatched = async (prompt, research, controller) => {
    const assistantId = `a_${Date.now()}`
    setMessagesBoth([...messagesRef.current.filter((m) => !m.streaming), { id: `u_${Date.now()}`, role: 'user', content: prompt }, { id: assistantId, role: 'assistant', content: '', streaming: true }])
    setInput('')
    setHomePrompt('')
    setConsoleLines([])
    setIncomplete([])
    setMobileTab('preview')
    const note = (text) => { setBuildStatus(text); setMessagesBoth(messagesRef.current.map((m) => (m.id === assistantId ? { ...m, content: text } : m))) }

    try {
      note('أخطط لملفات المشروع…')
      let names = []
      try {
        const planText = await askModel({
          system: FILELIST_SYSTEM,
          messages: [{ role: 'user', content: `المطلوب: ${prompt}\n\nبنية مقترحة من المحلّل الحتمي (ضمّن ما يناسب الطلب منها ولا تتجاهل ملفًا تحتاجه الواجهة): ${inferProjectStructure(prompt).files.join('، ')}` }],
          signal: controller.signal,
        })
        const seen = new Set()
        for (const match of planText.matchAll(/([A-Za-z0-9_][A-Za-z0-9_.\-/]*\.(?:html?|css|js|json|svg|md|txt))/gi)) {
          const clean = sanitizeFileName(match[1])
          if (clean && !seen.has(clean.toLowerCase())) { seen.add(clean.toLowerCase()); names.push(clean) }
        }
      } catch { /* نرجع للقائمة الافتراضية */ }
      if (!names.length) names = ['index.html', 'style.css', 'app.js']
      const indexName = names.find((n) => /^index\.html?$/i.test(n)) || 'index.html'
      const union = []
      const seenNames = new Set()
      for (const n of [indexName, ...inferProjectStructure(prompt).files, ...names]) {
        const key = String(n).toLowerCase()
        if (!seenNames.has(key)) { seenNames.add(key); union.push(n) }
      }
      names = union.slice(0, 8)

      const researchBlock = research ? `\n\n[معلومات مرجعية من الويب — اعتمد الحقائق والبنية واذكر المصدر في أي شرح]\n${research}` : ''
      const built = []
      const failed = []
      for (let i = 0; i < names.length; i += 1) {
        if (controller.signal.aborted) break
        const name = names[i]
        note(`أبني الملف ${i + 1} من ${names.length}: ${name}…`)
        const context = built.length
          ? `\n\n[ملفات سبق بناؤها في هذا المشروع — التزم بمعرّفاتها وكلاساتها وأسلوبها]\n${built.map((f) => `--- FILE: ${f.name} ---\n${f.content}`).join('\n\n').slice(0, 50000)}`
          : ''
        const text = await askModel({
          system: PER_FILE_SYSTEM.replace('FILE_NAME', name) + designContractText(paletteId) + context + researchBlock,
          messages: [{ role: 'user', content: `طلب المستخدم الكلي: ${prompt}\n\nالمهمة الآن: أنشئ الملف «${name}» كاملًا. خطة ملفات المشروع: ${names.join('، ')}` }],
          signal: controller.signal,
        })
        const parsed = parseFiles(text)
        const extOf = (n) => String(n).split('.').pop().toLowerCase()
        const file = parsed.find((f) => f.name.toLowerCase() === name.toLowerCase())
          || (parsed[0] && extOf(parsed[0].name) === extOf(name) ? parsed[0] : null)
        if (file && file.content.trim()) {
          built.push({ name, content: file.content })
          setFilesBoth([...built])
          setActiveFile(name)
          if (file.truncated) failed.push(`${name} (وصل مبتورًا — أكمله بزر الإكمال)`)
        } else {
          failed.push(name)
        }
      }

      if (controller.signal.aborted) {
        finishAssistant(assistantId, { content: built.length ? `أُوقف البناء بعد إنشاء ${built.length} ملف.` : 'أُوقف البناء قبل اكتمال أي ملف.' })
        return
      }
      setPreviewKey((k) => k + 1)
      if (built.length) {
        maybeRetitle(built)
        const enhancedBuilt = ensureSeoPwaFiles(built, { name: titleRef.current || 'تطبيق AIOS' })
        if (enhancedBuilt.length !== built.length) setFilesBoth(enhancedBuilt)
        finishAssistant(assistantId, {
          fileCount: built.length,
          content: `تم بناء المشروع ملفًا ملفًا (${built.length}/${names.length}).\n\nالملفات: ${built.map((f) => f.name).join('، ')}${failed.length ? `\n\nتعثرت: ${failed.join('، ')} — زر «أكمل الناقص» بالأسفل سيبنيها.` : '\n\nراجع المعاينة؛ أي تعديل تريده اكتبه هنا.'}`,
        })
        setIncomplete(failed.map((f) => f.split(' ')[0]))
        if (autoFix && failed.length && !controller.signal.aborted) {
          const missingNames = [...new Set(failed.map((f) => f.split(' ')[0]))]
          setBuildStatus('أكمل الملفات الناقصة تلقائيًا…')
          await runSingle(`أكمل بناء المشروع: أنشئ فقط الملفات التالية كاملة بوسوم <<<FILE>>> ملتزمًا بعقد التصميم ومعرّفات وكلاسات الملفات الحالية دون إعادة كتابة المكتملة:\n${missingNames.map((n) => `- ${n}`).join('\n')}`, research, controller, true, { isFix: true })
        }
        pushToast(`اكتمل البناء: ${built.length} ملف`, 'ok')
        recordActivity?.({ title: 'بناء كامل بالدفعات', area: 'منشئ التطبيقات', status: 'success', detail: `${built.length} ملف` })
        if (window.innerWidth >= 1024) setMobileTab('chat')
      } else {
        finishAssistant(assistantId, { content: 'تعذّر إنشاء أي ملف في البناء بالدفعات. جرّب «وضع سريع» من مبدّل وضع البناء أعلى المحادثة.' })
        pushToast('فشل البناء بالدفعات — جرّب الوضع السريع', 'error')
      }
    } catch (err) {
      if (controller.signal.aborted) { finishAssistant(assistantId, { content: 'أُوقف البناء قبل اكتماله.' }); return }
      const reason = err?.say || err?.hint || err?.message || 'خطأ غير معروف'
      finishAssistant(assistantId, { content: `تعذّر إكمال البناء بالدفعات.\n\n**السبب:** ${reason}` })
      pushToast('فشل البناء بالدفعات — راجع رسالة الخطأ', 'error')
    }
  }

  /* ── نقطة الدخول الموحدة للتوليد ── */
  const generate = async (rawPrompt) => {
    const prompt = String(rawPrompt || '').trim()
    if (!prompt || busyRef.current) return
    if (!user) { setLoginOpen(true); pushToast('تسجيل الدخول بـ Google مطلوب لتوليد التطبيقات بالذكاء الاصطناعي', 'warn'); return }
    if (settings.provider === 'local' && !settings.localModel) { pushToast('اختر نموذجًا محليًا أولًا من النماذج', 'warn'); return }
    if (settings.provider !== 'local' && !settings.cloudModel) { pushToast('اختر نموذجًا سحابيًا أولًا من الإعدادات', 'warn'); return }
    if (!projectIdRef.current) return

    const controller = new AbortController()
    abortRef.current = controller
    busyRef.current = true
    setBusy(true)
    try {
      const research = await gatherResearch(prompt, controller)
      if (controller.signal.aborted) return
      const newIntent = /(?:مشروع جديد|تطبيق جديد|موقع جديد|ابدأ من الصفر|from scratch|new app|new project)/i.test(prompt)
      const preserve = filesRef.current.length > 0 && !newIntent
      setBuildStatus(preserve ? 'النموذج يعدّل المشروع…' : 'النموذج يبني المشروع…')
      if (buildMode === 'batched' && !preserve) await runBatched(prompt, research, controller)
      else await runSingle(prompt, research, controller, preserve)
    } finally {
      busyRef.current = false
      setBusy(false)
      setBuildStatus('')
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  const stopGenerate = () => { try { abortRef.current?.abort() } catch { /* ignore */ } }

  const fixIssues = () => {
    const list = [
      ...runtimeErrors.map((e) => `[خطأ تشغيل في المعاينة] ${e.text}`),
      ...warnings.map((w) => `[فحص كود] ${w.text}`),
    ].slice(0, 16)
    if (!list.length) return
    generate(`أصلح المشاكل التالية في ملفات المشروع الحالية بأقل تغيير ممكن، وأخرج الملفات المتأثرة فقط كاملة بوسوم <<<FILE>>>:\n${list.join('\n')}`)
  }

  const continueIncomplete = () => {
    if (!incomplete.length) return
    generate(`أكمل بناء المشروع: أنشئ فقط الملفات التالية كاملة بوسوم <<<FILE>>> دون إعادة كتابة الملفات المكتملة، والتزم بمعرّفات وكلاسات الملفات الحالية:\n${incomplete.map((n) => `- ${n}`).join('\n')}`)
  }

  /* ── عمليات الملفات ── */
  const updateActiveContent = (value) => {
    if (!currentFile) return
    const next = filesRef.current.map((f) => (f.name === currentFile.name ? { ...f, content: value } : f))
    setFilesBoth(next)
  }

  const syncGutter = () => {
    const ed = editorRef.current
    const gu = gutterRef.current
    if (ed && gu) gu.scrollTop = ed.scrollTop
  }

  const onEditorKeyDown = (e) => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const ta = e.currentTarget
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const nv = updateActiveContentAsync(ta.value, start, end)
    requestAnimationFrame(() => { try { ta.selectionStart = ta.selectionEnd = start + 2 } catch { /* ignore */ } })
    void nv
  }
  const updateActiveContentAsync = (value, start, end) => {
    const nv = `${value.slice(0, start)}  ${value.slice(end)}`
    updateActiveContent(nv)
    return nv
  }

  const addFile = () => {
    const raw = newFileName.trim()
    setAddingFile(false)
    setNewFileName('')
    const name = sanitizeFileName(raw.includes('.') ? raw : `${raw}.txt`)
    if (!name) { pushToast('اسم ملف غير صالح', 'error'); return }
    if (filesRef.current.some((f) => f.name.toLowerCase() === name.toLowerCase())) { pushToast('يوجد ملف بهذا الاسم بالفعل', 'warn'); return }
    const skeleton = /\.html?$/i.test(name)
      ? '<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>تطبيق جديد</title>\n</head>\n<body>\n\n</body>\n</html>\n'
      : /\.css$/i.test(name) ? ':root {\n  /* ألوان وخطوط ومسافات المشروع */\n}\n' : /\.js$/i.test(name) ? '// منطق التطبيق\n' : ''
    setFilesBoth([...filesRef.current, { name, content: skeleton }])
    setActiveFile(name)
    pushToast(`أُضيف ${name}`, 'ok')
  }

  const deleteFile = (name) => {
    if (!window.confirm(`حذف الملف «${name}» من المشروع؟`)) return
    const next = filesRef.current.filter((f) => f.name !== name)
    setFilesBoth(next)
    setActiveFile(next[0]?.name || '')
  }

  const importFiles = async (fileList) => {
    const incoming = []
    for (const file of [...fileList]) {
      if (file.size > 512 * 1024) { pushToast(`«${file.name}» أكبر من 512KB وتخطيناه`, 'warn'); continue }
      const name = sanitizeFileName(file.name)
      if (!name) continue
      try { incoming.push({ name, content: await file.text() }) } catch { /* تخطي */ }
    }
    if (!incoming.length) return
    const next = mergeProjectFiles(filesRef.current, incoming)
    setFilesBoth(next)
    setActiveFile(incoming[0].name)
    pushToast(`استُورد ${incoming.length} ملفًا إلى المشروع`, 'ok')
  }

  /* ── تصدير ومعاينة خارجية ── */
  const safeBase = () => (sanitizeFileName(titleRef.current) || 'app').replace(/\s+/g, '-')

  const downloadHtml = async () => {
    if (!filesRef.current.length) { pushToast('لا ملفات لتنزيلها بعد', 'warn'); return }
    await saveTextFile(composeHtml(filesRef.current), `${safeBase()}.html`, 'text/html')
    pushToast('نُزّل التطبيق كملف HTML واحد مكتمل', 'ok')
  }

  const downloadZip = async () => {
    if (!filesRef.current.length) { pushToast('لا ملفات لتنزيلها بعد', 'warn'); return }
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      const bundle = buildDeploymentBundle(filesRef.current, { name: titleRef.current || 'AIOS App' })
      for (const f of bundle.files) zip.file(f.name, f.content)
      const have = new Set(bundle.files.map((f) => f.name.toLowerCase()))
      if (!have.has('server.js')) zip.file('server.js', SERVER_JS)
      if (!have.has('package.json')) zip.file('package.json', JSON.stringify({ name: safeBase(), private: true, version: '1.0.0', description: titleRef.current || 'AIOS App', scripts: { start: 'node server.js' }, engines: { node: '>=14' } }, null, 2) + '\n')
      zip.file('README-RUN.txt', [
        (titleRef.current || 'تطبيق AIOS') + ' — حزمة قابلة للتشغيل',
        '',
        'التشغيل الكامل (واجهة + خادم محلي):',
        '  1) ثبّت Node.js من nodejs.org',
        '  2) من داخل هذا المجلد شغّل:  node server.js',
        '  3) افتح:  http://localhost:3000',
        '',
        'التشغيل الثابت فقط: افتح index.html مباشرة في المتصفح.',
        '',
        'نقطة البيانات المحلية (اختيارية لصفحاتك):',
        '  GET  /api/data          — كل الإدخالات المحفوظة (data.json)',
        '  POST /api/data          — أرسل JSON فيحُفظ مضافًا بقائمة data.json',
        '  مثال من صفحة التطبيق: fetch("/api/data",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"اختبار"})})',
        '',
        'أُنشئ من استوديو AIOS بتاريخ ' + new Date().toISOString(),
        '',
      ].join('\n'))
      const blob = await zip.generateAsync({ type: 'blob' })
      await saveBlobFile(blob, `${safeBase()}.zip`)
      pushToast('نُزّلت حزمة المشروع ZIP', 'ok')
    } catch {
      pushToast('تعذّر إنشاء ملف ZIP', 'error')
    }
  }

  const copyHtml = async () => {
    if (!html) { pushToast('لا معاينة لنسخها بعد', 'warn'); return }
    try { await navigator.clipboard.writeText(html); pushToast('نُسخ HTML التطبيق كاملًا', 'ok') }
    catch { pushToast('تعذّر النسخ في هذا المتصفح', 'error') }
  }

  const openPreviewTab = () => {
    if (!html) { pushToast('لا معاينة بعد — ابنِ ملف index.html أولًا', 'warn'); return }
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  const startFromHome = async () => {
    const prompt = homePrompt.trim()
    if (!prompt) { createProject({}); return }
    const id = await createProject({ prompt })
    if (id) generate(prompt)
  }

  /* ── العرض: الصفحة الرئيسة ── */
  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return projects
    return projects.filter((p) => `${p.title} ${p.snippet || ''}`.toLowerCase().includes(q))
  }, [projects, searchQuery])

  const modeSwitch = (compact = false) => (
    <div className={`inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] p-1 ${compact ? '' : 'w-full sm:w-auto'}`} role="group" aria-label="وضع البناء">
      <button type="button" onClick={() => setBuildMode('single')} aria-pressed={buildMode === 'single'} title="مرور نموذج واحد — أسرع للتعديلات والتطبيقات الصغيرة" className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-bold transition ${buildMode === 'single' ? 'bg-white/[0.12] text-white shadow' : 'text-slate-400 hover:text-slate-100'}`}>
        <Icon name="Zap" size={13} /> سريع
      </button>
      <button type="button" onClick={() => setBuildMode('batched')} aria-pressed={buildMode === 'batched'} title="خطة ثم ملف لكل طلب — الأقوى للتطبيقات الكبيرة ولا يبتر الملفات" className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-bold transition ${buildMode === 'batched' ? 'grad-primary text-white shadow-lg' : 'text-slate-400 hover:text-slate-100'}`}>
        <Icon name="Layers" size={13} /> كامل بالدفعات
      </button>
    </div>
  )

  if (view === 'home') {
    return (
      <div className="relative h-full min-h-0 overflow-y-auto scroll-thin" dir="rtl">
        <LoginRequiredModal open={loginOpen} onClose={() => setLoginOpen(false)} pushToast={pushToast} />
        {/* توهجات محيطية هادئة خلف بطل الصفحة */}
        <div aria-hidden="true" className="pointer-events-none absolute -top-48 right-[8%] h-96 w-96 rounded-full bg-indigo-500/[0.12] blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute top-24 left-[6%] h-72 w-72 rounded-full bg-sky-500/[0.09] blur-3xl" />
        <main className="relative mx-auto w-full max-w-6xl px-4 pb-20 pt-12 sm:px-6">
          <header className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300/25 bg-indigo-400/[0.1] px-3 py-1 text-[11px] font-bold text-indigo-200">
              <Icon name="Sparkles" size={12} /> استوديو AIOS
            </span>
            <h1 className="mt-4 text-[30px] font-black leading-[1.25] text-white sm:text-[38px]">
              ابنِ تطبيقك من <span className="grad-text">جملة واحدة</span>
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-[13.5px] leading-relaxed text-slate-400">
              صف الفكرة بالعربية، واحصل على تطبيق عامل في معاينة حية — يُبنى ملفًا ملفًا، يُفحص تلقائيًا، ويُحفظ مع لقطاته للعودة في أي وقت.
            </p>
          </header>

          <section className="grad-border mx-auto mt-9 w-full max-w-3xl rounded-[26px] border border-white/[0.09] bg-[#0B101D]/95 p-4 shadow-2xl shadow-black/50 sm:p-5" aria-label="إنشاء تطبيق جديد">
            <textarea
              value={homePrompt}
              onChange={(e) => setHomePrompt(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); startFromHome() } }}
              rows={3}
              placeholder="مثال: تطبيق متابعة مصاريف — إضافة مصروف بتصنيف وتاريخ، ملخص شهري ومتوسط يومي، وحفظ على الجهاز…"
              aria-label="وصف التطبيق الجديد"
              className="w-full resize-none bg-transparent px-1.5 py-1 text-[15.5px] leading-relaxed text-slate-100 outline-none placeholder:text-slate-500"
            />
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3.5">
              {modeSwitch()}
              <label className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300">
                <Icon name="Palette" size={13} className="text-indigo-300" />
                <select value={paletteId} onChange={(e) => setPaletteId(e.target.value)} className="bg-transparent text-[11.5px] font-bold text-slate-100 outline-none" aria-label="لوحة تصميم التطبيق" title="عقد ألوان موحّد يُلزم كل ملفات التطبيق بهوية واحدة">
                  {DESIGN_PALETTES.map((p) => (<option key={p.id} value={p.id}>{p.label}</option>))}
                </select>
              </label>
              <div className="ms-auto flex items-center gap-2">
                <button type="button" onClick={() => createProject({})} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-4 py-2.5 text-[12.5px] font-bold text-slate-200 transition hover:bg-white/[0.07]">
                  <Icon name="Plus" size={14} /> مشروع فارغ
                </button>
                <button type="button" onClick={startFromHome} className="btn-primary inline-flex items-center gap-1.5 rounded-full px-6 py-2.5 text-[13px] font-extrabold text-white">
                  <Icon name="Rocket" size={15} strokeWidth={2.2} /> ابنِ الآن
                </button>
              </div>
            </div>
            <p className="mt-2.5 px-1 text-[10.5px] leading-relaxed text-slate-500">
              <span className="font-bold text-slate-300">كامل بالدفعات:</span> خطة ملفات ثم ملف لكل طلب — الأقوى للتطبيقات الكبيرة حتى لا يُبتر أي ملف.
              <span className="font-bold text-slate-300"> سريع:</span> مرور واحد — مناسب للتعديلات والنماذج الأولية. <span className="text-slate-600">Ctrl+Enter للبدء فورًا.</span>
            </p>
          </section>

          <section className="mt-12" aria-labelledby="templates-h">
            <div className="flex items-baseline gap-2">
              <h2 id="templates-h" className="text-[16px] font-extrabold text-white">قوالب فورية مجرّبة</h2>
              <span className="text-[11px] text-slate-500">تعمل بلا نموذج وبلا انتظار — ثم خصّصها بالمحادثة</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {BUILDER_TEMPLATES.filter((t) => t.id === 'store' || t.id === 'tools' || t.id === 'islamic').map((tpl) => (
                <article key={tpl.id} className="glass-hover group rounded-[22px] border border-white/[0.08] bg-white/[0.02] p-5 transition hover:border-indigo-300/30 hover:bg-white/[0.035]">
                  <span className="grad-primary flex h-12 w-12 items-center justify-center rounded-2xl shadow-lg shadow-indigo-500/20">
                    <Icon name={tpl.icon} size={20} className="text-white" strokeWidth={2.1} />
                  </span>
                  <h3 className="mt-3.5 text-[14.5px] font-extrabold text-white">{tpl.label}</h3>
                  <p className="mt-1.5 line-clamp-2 min-h-[38px] text-[12px] leading-relaxed text-slate-400">{tpl.desc}</p>
                  <div className="mt-3.5 flex items-center gap-2">
                    <span className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] font-semibold text-slate-400">{tpl.files().length} ملفات جاهزة</span>
                    <button type="button" onClick={() => createFromTemplate(tpl)} className="btn-primary ms-auto inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-extrabold text-white">
                      <Icon name="Rocket" size={13} /> إنشاء فوري
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="mt-12" aria-labelledby="ideas-h">
            <div className="flex items-baseline gap-2">
              <h2 id="ideas-h" className="text-[16px] font-extrabold text-white">أفكار تبدأ منها</h2>
              <span className="text-[11px] text-slate-500">انقر أي فكرة فتُكتب في صندوق الإنشاء أعلاه</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IDEAS.map((idea) => (
                <button
                  key={idea.title}
                  type="button"
                  onClick={() => setHomePrompt(idea.text)}
                  className="glass-hover group rounded-[22px] border border-white/[0.08] bg-white/[0.02] p-4.5 text-right transition hover:border-indigo-300/30 hover:bg-white/[0.035]"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-300/20 bg-indigo-400/[0.1] transition group-hover:bg-indigo-400/[0.18]">
                      <Icon name={idea.icon} size={17} className="text-indigo-300" />
                    </span>
                    <span className="text-[13.5px] font-extrabold text-white">{idea.title}</span>
                    <Icon name="ArrowUpRight" size={15} className="ms-auto text-slate-600 transition group-hover:text-indigo-300" />
                  </span>
                  <span className="mt-2.5 line-clamp-2 block text-[11.5px] leading-relaxed text-slate-400">{idea.text}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="mt-14" aria-labelledby="projects-h">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="projects-h" className="text-[18px] font-extrabold text-white">مشاريعي</h2>
              <span className="rounded-full border border-white/[0.12] px-2 py-0.5 text-[10.5px] font-bold text-slate-400">{projects.length}</span>
              <label className="relative ms-auto w-full sm:w-64">
                <span className="sr-only">بحث في المشاريع</span>
                <Icon name="Search" size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث في مشاريعك…"
                  className="field w-full rounded-full py-2.5 pl-4 pr-9 text-[12.5px] text-slate-100 outline-none"
                />
              </label>
            </div>

            {!projectsLoaded ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
                {[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-[22px] border border-white/[0.06] bg-white/[0.02]" />)}
              </div>
            ) : filteredProjects.length === 0 ? (
              <div className="mt-4 rounded-[22px] border border-dashed border-white/[0.12] px-5 py-12 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03]">
                  <Icon name="LayoutTemplate" size={24} className="text-slate-500" />
                </span>
                <p className="mt-3 text-[13.5px] font-bold text-slate-200">{searchQuery.trim() ? 'لا مشاريع مطابقة لبحثك' : 'لا مشاريع بعد'}</p>
                <p className="mt-1 text-[11.5px] text-slate-500">اكتب فكرة في الصندوق أعلاه وابدأ أول مشروع — يُحفظ تلقائيًا هنا مع لقطاته.</p>
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProjects.map((p) => (
                  <article key={p.id} className="glass-hover group rounded-[22px] border border-white/[0.08] bg-white/[0.02] p-4.5 transition hover:border-indigo-300/25 hover:bg-white/[0.035]">
                    {renamingId === p.id ? (
                      <div className="flex items-center gap-1.5" onKeyDown={(e) => { if (e.key === 'Enter') renameProject(p.id, renameValue); if (e.key === 'Escape') setRenamingId(null) }}>
                        <input autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} className="field min-w-0 flex-1 rounded-xl px-2.5 py-2 text-[12.5px]" aria-label="اسم المشروع الجديد" />
                        <button type="button" onClick={() => renameProject(p.id, renameValue)} className="grad-primary rounded-xl p-2.5 text-white" aria-label="تأكيد التسمية"><Icon name="Check" size={14} /></button>
                        <button type="button" onClick={() => setRenamingId(null)} className="rounded-xl border border-white/10 p-2.5 text-slate-300" aria-label="إلغاء"><Icon name="X" size={14} /></button>
                      </div>
                    ) : (
                      <>
                        <button type="button" onClick={() => openProject(p.id)} className="block w-full text-right">
                          <span className="flex items-start gap-2.5">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-300/20 bg-indigo-400/[0.08] transition group-hover:bg-indigo-400/[0.16]">
                              <Icon name="FileCode2" size={16} className="text-indigo-300" />
                            </span>
                            <span className="min-w-0 flex-1 pt-0.5">
                              <span className="block truncate text-[13.5px] font-extrabold text-white">{p.title}</span>
                              <span className="mt-0.5 block text-[10px] text-slate-500">{timeAgo(p.updatedAt) || '—'}</span>
                            </span>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${p.fileCount > 0 ? 'border-emerald-300/30 bg-emerald-400/[0.1] text-emerald-300' : 'border-white/[0.12] text-slate-400'}`}>{p.fileCount > 0 ? 'جاهز' : 'مسودة'}</span>
                          </span>
                          <span className="mt-2.5 line-clamp-2 block min-h-[34px] text-[11.5px] leading-relaxed text-slate-400">{p.snippet || 'مشروع فارغ — افتحه لبدء البناء'}</span>
                        </button>
                        <div className="mt-3 flex items-center gap-2 text-[10.5px] text-slate-500">
                          <span>{p.fileCount} ملف</span>
                          {p.snapshotCount > 0 && <span className="inline-flex items-center gap-1"><span className="h-1 w-1 rounded-full bg-slate-600" />{p.snapshotCount} لقطة</span>}
                        </div>
                        <div className="mt-3 flex gap-1.5 border-t border-white/[0.06] pt-3">
                          <button type="button" onClick={() => openProject(p.id)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-indigo-400/[0.14] px-2 py-2 text-[11.5px] font-bold text-indigo-200 transition hover:bg-indigo-400/25">
                            <Icon name="FolderOpen" size={13} /> فتح المشروع
                          </button>
                          <button type="button" onClick={() => { setRenamingId(p.id); setRenameValue(p.title) }} className="inline-flex items-center gap-1 rounded-full border border-white/[0.09] px-3 py-2 text-[11px] font-semibold text-slate-300 transition hover:bg-white/[0.06]" aria-label={`إعادة تسمية ${p.title}`}>
                            <Icon name="Pencil" size={12} /> تسمية
                          </button>
                          <button type="button" onClick={() => deleteProject(p.id)} className="inline-flex items-center gap-1 rounded-full border border-rose-400/20 px-3 py-2 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-400/10" aria-label={`حذف ${p.title}`}>
                            <Icon name="Trash2" size={12} /> حذف
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>
    )
  }

  /* ── مساحة العمل: ثلاث لوحات تُركَّب مرة واحدة، والتبديل بـ CSS فقط ── */
  const paneClass = (tab) => `${mobileTab === tab ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col lg:flex`

  const chatPane = (
    <div className="flex h-full min-h-0 flex-col bg-[#0A0E18]">
      <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-3.5 py-2.5">
        <span className="grad-primary flex h-8 w-8 items-center justify-center rounded-xl shadow-md shadow-indigo-500/20">
          <Icon name="Bot" size={15} className="text-white" />
        </span>
        <span className="leading-tight">
          <span className="block text-[12px] font-extrabold text-white">مساعد البناء</span>
          <span className="block text-[9.5px] text-slate-500">يكتب الملفات ويصلح تلقائيًا</span>
        </span>
        <button type="button" onClick={() => setAutoFix((v) => !v)} aria-pressed={autoFix} title="بعد كل توليد: تشغيل بوابة الجودة الموحدة وإصلاح تلقائي واحد عند وجود ملاحظات" className={`ms-auto inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${autoFix ? 'border-emerald-300/30 bg-emerald-400/[0.12] text-emerald-200' : 'border-white/10 text-slate-400 hover:text-slate-200'}`}>
          <Icon name="Wrench" size={11} /> إصلاح تلقائي
        </button>
        {modeSwitch(true)}
      </div>
      <div ref={chatEndRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto scroll-thin px-3.5 py-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center px-3 pt-8 text-center">
            <span className="grad-primary flex h-14 w-14 items-center justify-center rounded-[20px] shadow-xl shadow-indigo-500/25">
              <Icon name="Sparkles" size={24} className="text-white" strokeWidth={2.1} />
            </span>
            <p className="mt-3.5 text-[13px] font-extrabold text-white">صف التطبيق الذي تريده</p>
            <p className="mt-1 max-w-[260px] text-[11.5px] leading-relaxed text-slate-500">سأبني الملفات ملفًا ملفًا وأعرض النتيجة في المعاينة مباشرة، مع فحص جودة وإصلاح تلقائي.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {QUICK_SUGGESTIONS.map((s) => (
                <button key={s.label} type="button" onClick={() => setInput(s.text)} className="rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-indigo-300/30 hover:text-white">
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => {
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex justify-start">
                <div className="grad-primary max-w-[90%] rounded-[20px] rounded-tr-md px-3.5 py-2.5 shadow-lg shadow-indigo-500/15">
                  <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-white">{m.content}</p>
                </div>
              </div>
            )
          }
          const shown = displayContent(m.content)
          return (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[92%]">
                <div className="rounded-[20px] rounded-tl-md border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
                  {m.streaming && !shown ? (
                    <p className="flex items-center gap-2 text-[11.5px] text-slate-400">
                      <Icon name="Loader2" size={13} className="animate-spin text-indigo-300" />
                      {buildStatus || 'النموذج يكتب الآن…'}
                    </p>
                  ) : shown ? (
                    <Markdown text={shown} streaming={!!m.streaming} />
                  ) : (
                    <p className="text-[11.5px] text-slate-300">{m.fileCount ? `اكتمل — ${m.fileCount} ملف. راجع المعاينة.` : 'اكتمل الرد.'}</p>
                  )}
                </div>
                {!m.streaming && m.fileCount > 0 && (
                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-300/25 bg-emerald-400/[0.1] px-2 py-0.5 text-[9.5px] font-bold text-emerald-300">
                    <Icon name="Files" size={10} /> {m.fileCount} ملف في المشروع
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {(busy || runtimeErrors.length > 0 || warnings.length > 0 || incomplete.length > 0) && (
        <div className="shrink-0 space-y-1.5 border-t border-white/[0.06] px-3.5 py-2.5">
          {busy && <p className="flex items-center gap-2 rounded-xl border border-indigo-300/20 bg-indigo-400/[0.08] px-2.5 py-1.5 text-[11px] text-indigo-200"><Icon name="Loader2" size={12} className="animate-spin" /> {buildStatus || 'النموذج يعمل…'} — الملفات المكتملة تظهر في المعاينة فورًا</p>}
          {!busy && runtimeErrors.length > 0 && (
            <p className="rounded-xl border border-rose-300/20 bg-rose-400/[0.08] px-2.5 py-1.5 text-[11px] leading-relaxed text-rose-200"><span className="font-bold">أخطاء في المعاينة ({runtimeErrors.length}):</span> {runtimeErrors[0].text}{warnings.length ? ` + ${warnings.length} ملاحظة فحص` : ''}</p>
          )}
          {!busy && runtimeErrors.length === 0 && warnings.length > 0 && (
            <p className="rounded-xl border border-amber-300/20 bg-amber-400/[0.08] px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200/90"><span className="font-bold">ملاحظات فحص الكود ({warnings.length}):</span> {warnings[0].text}</p>
          )}
          {!busy && incomplete.length > 0 && (
            <p className="rounded-xl border border-amber-300/20 bg-amber-400/[0.06] px-2.5 py-1.5 text-[10.5px] leading-relaxed text-amber-200/80">ملفات لم تكتمل: {incomplete.join('، ')}</p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {!busy && (runtimeErrors.length > 0 || warnings.length > 0) && (
              <button type="button" onClick={fixIssues} className="inline-flex items-center gap-1.5 rounded-full bg-rose-400/[0.14] border border-rose-300/25 px-3 py-1.5 text-[11px] font-bold text-rose-200 transition hover:bg-rose-400/25">
                <Icon name="Wrench" size={12} /> أصلح كل هذه المشاكل تلقائيًا
              </button>
            )}
            {!busy && incomplete.length > 0 && (
              <button type="button" onClick={continueIncomplete} className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/[0.14] border border-amber-300/25 px-3 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-400/25">
                <Icon name="Play" size={12} /> أكمل الملفات الناقصة
              </button>
            )}
          </div>
          {!busy && (runtimeErrors.length > 0 || warnings.length > 0) && (
            <p className="text-[10px] text-slate-500">القائمة الكاملة للملاحظات والأخطاء أسفل المعاينة.</p>
          )}
        </div>
      )}

      <div className="shrink-0 border-t border-white/[0.07] p-3.5">
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); generate(input) } }}
            rows={2}
            placeholder={files.length ? 'اطلب تعديلًا… مثال: أضف بحثًا فوريًا وصفحة تفاصيل' : 'صف التطبيق الذي تريده…'}
            aria-label="طلب تعديل أو إنشاء"
            className="field min-h-[48px] flex-1 resize-none rounded-2xl px-3.5 py-3 text-[13px] leading-relaxed"
          />
          {busy ? (
            <button type="button" onClick={stopGenerate} className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-2xl bg-rose-500/20 border border-rose-400/30 text-rose-200 transition hover:bg-rose-500/30" aria-label="إيقاف التوليد">
              <Icon name="Square" size={16} />
            </button>
          ) : (
            <button type="button" onClick={() => generate(input)} disabled={!input.trim()} className="btn-primary flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-2xl text-white disabled:opacity-40" aria-label="إرسال">
              <Icon name="Send" size={17} strokeWidth={2.2} />
            </button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[9.5px] text-slate-600">Enter للإرسال · Shift+Enter لسطر جديد{files.length ? ' · تُحفظ لقطة تلقائيًا قبل كل تعديل' : ''}</p>
      </div>
    </div>
  )

  const filesPane = (
    <div className="flex h-full min-h-0 flex-col bg-[#080B13]">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-3 py-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-indigo-300/20 bg-indigo-400/[0.08]">
          <Icon name="FileCode2" size={14} className="text-indigo-300" />
        </span>
        <span className="text-[12px] font-extrabold text-white">الملفات</span>
        <span className="rounded-full border border-white/[0.1] px-1.5 py-0.5 text-[10px] font-bold text-slate-400">{files.length}</span>
        <div className="ms-auto flex items-center gap-1">
          <button type="button" onClick={() => { pushSnapshot('لقطة يدوية'); pushToast('حُفظت لقطة من الحالة الحالية', 'ok') }} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.07]" title="حفظ نسخة من الملفات الآن للاستعادة لاحقًا">
            <Icon name="History" size={12} /> لقطة
          </button>
          <button type="button" onClick={() => setShowSnapshots((v) => !v)} aria-expanded={showSnapshots} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition ${showSnapshots ? 'border-indigo-300/30 bg-indigo-400/[0.12] text-indigo-100' : 'border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.07]'}`}>
            <Icon name="RotateCcw" size={12} /> النسخ{snapshots.length > 0 ? ` (${snapshots.length})` : ''}
          </button>
          <button type="button" onClick={() => { setAddingFile((v) => !v); setNewFileName('') }} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.07]">
            <Icon name="FilePlus2" size={12} /> ملف
          </button>
          <button type="button" onClick={() => importInputRef.current?.click()} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.07]">
            <Icon name="UploadCloud" size={12} /> استيراد
          </button>
          <input ref={importInputRef} type="file" multiple accept=".html,.htm,.css,.js,.json,.md,.txt,.svg,.xml,.csv" className="hidden" onChange={(e) => { if (e.target.files) importFiles(e.target.files); e.target.value = '' }} aria-label="استيراد ملفات نصية إلى المشروع" />
        </div>
      </div>

      {showSnapshots && (
        <div className="shrink-0 border-b border-white/[0.06] bg-[#0A0E18] px-3 py-2.5">
          {snapshots.length === 0 ? (
            <p className="text-[11px] leading-relaxed text-slate-500">لا لقطات بعد. تُحفظ لقطة تلقائيًا قبل كل تعديل بالمحادثة، ويمكنك حفظ لقطة يدوية بزر «لقطة».</p>
          ) : (
            <div className="max-h-[150px] space-y-1.5 overflow-y-auto scroll-thin">
              {snapshots.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5">
                  <Icon name="History" size={12} className="shrink-0 text-indigo-300" />
                  <span className="min-w-0 flex-1 truncate text-[11px] text-slate-200">{s.label}</span>
                  <span className="shrink-0 text-[9.5px] text-slate-500">{clockTime(s.at)} · {(s.files || []).length} ملف</span>
                  <button type="button" onClick={() => restoreSnapshot(s)} className="shrink-0 rounded-full bg-indigo-400/[0.16] border border-indigo-300/25 px-2.5 py-1 text-[10px] font-bold text-indigo-200 transition hover:bg-indigo-400/30">استعادة</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {addingFile && (
        <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-3 py-2" onKeyDown={(e) => { if (e.key === 'Enter') addFile(); if (e.key === 'Escape') setAddingFile(false) }}>
          <input autoFocus value={newFileName} onChange={(e) => setNewFileName(e.target.value)} placeholder="اسم الملف — مثال: details.css" dir="ltr" className="field min-w-0 flex-1 rounded-xl px-2.5 py-2 text-left font-mono text-[12px]" aria-label="اسم الملف الجديد" />
          <button type="button" onClick={addFile} className="grad-primary rounded-xl px-3.5 py-2 text-[11px] font-extrabold text-white">إضافة</button>
          <button type="button" onClick={() => setAddingFile(false)} className="rounded-xl border border-white/10 p-2 text-slate-300" aria-label="إلغاء إضافة ملف"><Icon name="X" size={13} /></button>
        </div>
      )}
      <div className="flex shrink-0 gap-1 overflow-x-auto scroll-thin px-2.5 py-2" role="tablist" aria-label="ملفات المشروع">
        {files.length === 0 && <p className="px-1 py-2 text-[11px] text-slate-500">لا ملفات بعد — ابدأ بالمحادثة أو أضف ملفًا يدويًا.</p>}
        {files.map((f) => (
          <button
            key={f.name}
            type="button"
            role="tab"
            aria-selected={currentFile?.name === f.name}
            onClick={() => setActiveFile(f.name)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 font-mono text-[11px] transition ${currentFile?.name === f.name ? 'bg-indigo-400/[0.14] text-indigo-100 border border-indigo-300/25' : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'}`}
          >
            <Icon name="FileCode2" size={12} /> <span dir="ltr">{f.name}</span>
          </button>
        ))}
      </div>
      {currentFile && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-2 px-3.5 pb-2">
            <span dir="ltr" className="min-w-0 truncate font-mono text-[11px] text-slate-400">{currentFile.name}</span>
            <span className="text-[9.5px] text-slate-600">{lineCount} سطر · {(currentFile.content.length / 1024).toFixed(1)} KB</span>
            <button type="button" onClick={() => deleteFile(currentFile.name)} className="ms-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold text-rose-300 transition hover:bg-rose-400/10" aria-label={`حذف ${currentFile.name}`}>
              <Icon name="Trash2" size={11} /> حذف الملف
            </button>
          </div>
          <div dir="ltr" className="flex min-h-0 flex-1 border-t border-white/[0.06] bg-[#05070C]">
            <div ref={gutterRef} aria-hidden="true" className="w-11 shrink-0 select-none overflow-hidden border-l border-white/[0.05] py-3 text-left font-mono text-[11px] leading-[20px] text-slate-600">
              {Array.from({ length: Math.min(lineCount, 3000) }, (_, i) => (
                <div key={i} className="px-2" dir="ltr">{i + 1}</div>
              ))}
            </div>
            <textarea
              ref={editorRef}
              value={currentFile.content}
              onChange={(e) => updateActiveContent(e.target.value)}
              onScroll={syncGutter}
              onKeyDown={onEditorKeyDown}
              dir="ltr"
              wrap="off"
              spellCheck={false}
              aria-label={`تحرير ${currentFile.name}`}
              className="min-h-0 min-w-0 flex-1 resize-none overflow-auto scroll-thin bg-transparent px-3.5 py-3 text-left font-mono text-[12.5px] leading-[20px] text-slate-200 outline-none"
            />
          </div>
        </div>
      )}
    </div>
  )

  const deviceWidth = device === 'phone' ? 'max-w-[390px] rounded-[28px] border-white/[0.16]' : device === 'tablet' ? 'max-w-[768px] rounded-2xl border-white/[0.12]' : 'rounded-2xl border-white/[0.08]'

  const previewPane = (
    <div className="flex h-full min-h-0 flex-col bg-[#05070C]" style={{ backgroundImage: 'radial-gradient(ellipse 70% 45% at 50% 0%, rgba(99,102,241,0.10), transparent 70%)' }}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-3 py-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-indigo-300/20 bg-indigo-400/[0.08]">
          <Icon name="Eye" size={14} className="text-indigo-300" />
        </span>
        <span className="text-[12px] font-extrabold text-white">المعاينة</span>
        {gate && (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold ${gate.ok ? 'bg-emerald-400/[0.12] border-emerald-300/25 text-emerald-200' : gate.okCount / Math.max(1, gate.total) >= 0.7 ? 'bg-amber-400/[0.12] border-amber-300/25 text-amber-200' : 'bg-rose-400/[0.12] border-rose-300/25 text-rose-200'}`}
            title="نتيجة بوابة الجودة الموحدة: فحوص بنية ووظائف وSEO/PWA وصدق المحتوى"
          >
            <Icon name="ShieldCheck" size={11} /> الجودة {gate.okCount}/{gate.total}
          </span>
        )}
        {runtimeErrors.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-400/[0.14] border border-rose-300/25 px-2 py-1 text-[10px] font-bold text-rose-200">
            <Icon name="AlertTriangle" size={11} /> {runtimeErrors.length} خطأ
          </span>
        )}
        <div className="ms-auto flex items-center gap-1.5">
          <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] p-1" role="group" aria-label="عرض المعاينة">
            <button type="button" onClick={() => setDevice('full')} aria-pressed={device === 'full'} title="عرض كامل" className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition ${device === 'full' ? 'bg-white/[0.12] text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}>
              <Icon name="Monitor" size={12} /> <span className="hidden xl:inline">كامل</span>
            </button>
            <button type="button" onClick={() => setDevice('tablet')} aria-pressed={device === 'tablet'} title="عرض لوحي" className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition ${device === 'tablet' ? 'bg-white/[0.12] text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}>
              <Icon name="Layout" size={12} /> <span className="hidden xl:inline">لوحي</span>
            </button>
            <button type="button" onClick={() => setDevice('phone')} aria-pressed={device === 'phone'} title="عرض هاتف" className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition ${device === 'phone' ? 'bg-white/[0.12] text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}>
              <Icon name="Smartphone" size={12} /> <span className="hidden xl:inline">هاتف</span>
            </button>
          </div>
          <button type="button" onClick={() => { setConsoleLines([]); setPreviewKey((k) => k + 1) }} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-slate-200 transition hover:bg-white/[0.07]" title="تحديث المعاينة">
            <Icon name="RefreshCw" size={13} />
          </button>
          <button type="button" onClick={openPreviewTab} disabled={!html} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-slate-200 transition hover:bg-white/[0.07] disabled:opacity-40" title="فتح المعاينة في تبويب متصفح جديد كامل">
            <Icon name="ExternalLink" size={13} />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin p-3">
        {html ? (
          <div className={`mx-auto h-full overflow-hidden border shadow-2xl shadow-black/60 transition-all ${deviceWidth}`}>
            <iframe
              ref={previewFrameRef}
              key={previewKey}
              title="معاينة التطبيق"
              sandbox="allow-scripts allow-forms"
              referrerPolicy="no-referrer"
              srcDoc={previewDoc}
              className="h-full w-full bg-white"
            />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center">
            <div>
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] border border-dashed border-white/[0.14] bg-white/[0.02]">
                <Icon name="Monitor" size={26} className="text-slate-500" />
              </span>
              <p className="mt-3 text-[13px] font-bold text-slate-200">لا معاينة بعد</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">عندما يبني المساعد أول ملف index.html ستظهر المعاينة هنا فورًا.</p>
            </div>
          </div>
        )}
      </div>
      {(consoleLines.length > 0 || warnings.length > 0 || (gate && !gate.ok)) && (
        <div className="max-h-[190px] shrink-0 space-y-1 overflow-y-auto scroll-thin border-t border-white/[0.07] bg-[#0A0D14] px-3.5 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
            <Icon name="Bug" size={11} /> فحص المعاينة والكود — كل الملاحظات
          </p>
          {consoleLines.map((c) => (
            <p key={c.id} dir="ltr" className="text-left font-mono text-[10.5px] leading-relaxed text-rose-300/90">⚠ {c.text}</p>
          ))}
          {warnings.map((w, i) => (
            <p key={`w_${i}`} className="text-[10.5px] leading-relaxed text-amber-200/85">{w.text}</p>
          ))}
          {gate && (
            <div className="mt-1.5 space-y-0.5 border-t border-white/[0.06] pt-1.5">
              <p className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
                <Icon name="ShieldCheck" size={11} className="text-indigo-300" /> بوابة الجودة الموحدة — {gate.okCount}/{gate.total} ناجح
              </p>
              {gate.rows.map((r) => (
                <p key={r.id} className={`text-[10.5px] leading-relaxed ${r.ok ? 'text-emerald-300/75' : 'text-rose-200/90'}`}>
                  {r.ok ? '✓' : '✗'} {r.label} — {r.detail}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )

  const saveLabel = saveState === 'saving' || saveState === 'pending' ? 'جارٍ الحفظ…' : saveState === 'error' ? 'تعذّر الحفظ' : saveState === 'saved' ? 'محفوظ' : ''

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#070A12]" dir="rtl">
      <LoginRequiredModal open={loginOpen} onClose={() => setLoginOpen(false)} pushToast={pushToast} />

      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-white/[0.07] bg-[#0A0E18]/95 px-3 backdrop-blur">
        <button type="button" onClick={goHome} className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11.5px] font-bold text-slate-300 transition hover:bg-white/[0.06] hover:text-white" aria-label="العودة إلى مشاريعي">
          <Icon name="ArrowRight" size={15} /> <span className="hidden sm:inline">مشاريعي</span>
        </button>
        <span className="hidden h-5 w-px bg-white/[0.09] sm:block" aria-hidden="true" />
        <input
          value={title}
          onChange={(e) => { titleRef.current = e.target.value; setTitle(e.target.value) }}
          onBlur={() => { if (title.trim()) { titleRef.current = title.trim(); setTitle(titleRef.current); refreshProjects() } }}
          className="min-w-0 flex-1 rounded-xl bg-transparent px-2.5 py-2 text-[13.5px] font-extrabold text-white outline-none transition hover:bg-white/[0.04] focus:bg-white/[0.05]"
          aria-label="اسم المشروع"
        />
        {saveLabel && (
          <span className={`hidden shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold sm:inline-flex ${saveState === 'error' ? 'border-rose-300/25 bg-rose-400/[0.1] text-rose-300' : 'border-white/[0.09] bg-white/[0.03] text-slate-400'}`}>
            {saveState === 'error' ? <Icon name="AlertTriangle" size={11} /> : <Icon name="Check" size={11} />}
            {saveLabel}
          </span>
        )}
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={copyHtml} disabled={!html} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.07] disabled:opacity-40" title="نسخ HTML التطبيق المدمج كاملًا">
            <Icon name="Copy" size={12} /> <span className="hidden lg:inline">نسخ HTML</span>
          </button>
          <button type="button" onClick={downloadHtml} disabled={!files.length} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.07] disabled:opacity-40">
            <Icon name="Download" size={12} /> <span className="hidden sm:inline">HTML</span>
          </button>
          <button type="button" onClick={downloadZip} disabled={!files.length} className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[11.5px] font-extrabold text-white disabled:opacity-40">
            <Icon name="FileArchive" size={13} /> <span className="hidden sm:inline">تنزيل ZIP</span>
          </button>
        </div>
      </header>

      {/* تبويبات الهاتف/الألواح — على نفس النسخ المركبة مرة واحدة */}
      <div className="flex shrink-0 gap-1 border-b border-white/[0.06] bg-[#0A0E18] px-3 py-2 lg:hidden" role="tablist" aria-label="أقسام مساحة العمل">
        {[
          { id: 'chat', label: 'المحادثة', icon: 'MessageSquare' },
          { id: 'files', label: 'الملفات', icon: 'FileCode2' },
          { id: 'preview', label: 'المعاينة', icon: 'Eye' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mobileTab === t.id}
            onClick={() => setMobileTab(t.id)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-[11.5px] font-bold transition ${mobileTab === t.id ? 'bg-indigo-400/[0.16] text-indigo-100' : 'text-slate-400 hover:bg-white/[0.05]'}`}
          >
            <Icon name={t.icon} size={13} /> {t.label}
            {t.id === 'files' && files.length > 0 && <span className="rounded-full bg-white/[0.1] px-1.5 py-px text-[9px]">{files.length}</span>}
            {t.id === 'preview' && runtimeErrors.length > 0 && <span className="rounded-full bg-rose-400/25 px-1.5 py-px text-[9px] text-rose-100">{runtimeErrors.length}</span>}
          </button>
        ))}
      </div>

      {/* حاوية واحدة: عمود واحد على الصغير/المتوسط، وثلاثة أعمدة على الواسع */}
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[360px_minmax(0,1fr)_minmax(0,1.15fr)]">
        <section className={`${paneClass('chat')} border-l border-white/[0.06]`} aria-label="محادثة البناء">{chatPane}</section>
        <section className={`${paneClass('files')} border-l border-white/[0.06]`} aria-label="ملفات المشروع">{filesPane}</section>
        <section className={paneClass('preview')} aria-label="معاينة التطبيق">{previewPane}</section>
      </div>
    </div>
  )
}
