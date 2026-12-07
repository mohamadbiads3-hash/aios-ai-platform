/* مساعدات نقية لميزات الأقسام الإضافية (لوحة القيادة، المحادثة، الاستوديو،
 * التعليم، الكمبيوتر، النماذج). كل دالة تعمل على نصوص/بيانات محلية فقط. */

export function escapeHtmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function estimateTokens(text) {
  const s = String(text || '')
  if (!s) return 0
  const arabic = (s.match(/[\u0600-\u06FF]/g) || []).length
  const other = Math.max(0, s.length - arabic)
  return Math.max(1, Math.ceil(arabic / 1.9 + other / 4))
}

export function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length
}

export function extractLinks(text) {
  const found = String(text || '').match(/https?:\/\/[^\s"'<>)}\]]+/gi) || []
  return [...new Set(found.map((u) => u.replace(/[.,;:]+$/, '')))]
}

export function extractCodeBlocks(text) {
  const out = []
  const re = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g
  let m
  while ((m = re.exec(String(text || ''))) !== null) {
    out.push({ lang: m[1] || 'code', code: m[2].replace(/\n$/, '') })
  }
  return out
}

export function extractTasks(text) {
  const tasks = []
  for (const line of String(text || '').split('\n')) {
    const t = line.trim()
    const checked = t.match(/^[-*•]\s*\[([ xX])\]\s*(.+)$/)
    if (checked) {
      tasks.push({ done: checked[1].toLowerCase() === 'x', text: checked[2].trim() })
      continue
    }
    const plain = t.match(/^[-*•]\s+(.{4,})$/) || t.match(/^\d+[.)]\s+(.{4,})$/)
    if (plain) tasks.push({ done: false, text: plain[1].trim() })
  }
  return tasks
}

export function conversationStats(messages) {
  const list = Array.isArray(messages) ? messages : []
  const user = list.filter((m) => m.role === 'user')
  const assistant = list.filter((m) => m.role !== 'user' && m.content)
  const allText = list.map((m) => String(m.content || '')).join('\n')
  const assistantChars = assistant.map((m) => String(m.content || '').length)
  return {
    messages: list.length,
    userCount: user.length,
    assistantCount: assistant.length,
    words: countWords(allText),
    chars: allText.length,
    tokens: estimateTokens(allText),
    avgAssistantChars: assistant.length ? Math.round(assistantChars.reduce((a, b) => a + b, 0) / assistant.length) : 0,
    links: extractLinks(allText).length,
    codeBlocks: extractCodeBlocks(allText).length,
    tasks: extractTasks(allText).length,
  }
}

export function conversationToMarkdown(messages, title = 'محادثة') {
  const lines = [`# ${String(title || 'محادثة')}`, '', `تاريخ التصدير: ${new Date().toLocaleString('ar')}`, '']
  for (const m of Array.isArray(messages) ? messages : []) {
    lines.push(`## ${m.role === 'user' ? 'أنت' : 'المساعد'}${m.model ? ` (${m.model})` : ''}`, '', String(m.content || ''), '')
  }
  return lines.join('\n')
}

export function conversationToHtml(messages, title = 'محادثة') {
  const rows = (Array.isArray(messages) ? messages : [])
    .map((m) => {
      const who = m.role === 'user' ? 'أنت' : 'المساعد'
      const color = m.role === 'user' ? '#312e81' : '#052e22'
      return `<section style="border:1px solid #22304d;border-radius:12px;padding:12px 14px;margin:10px 0;background:${color}"><h2 style="font-size:13px;margin:0 0 8px;color:#e5e7eb">${escapeHtmlText(who)}${m.model ? ` <span style="color:#94a3b8">(${escapeHtmlText(m.model)})</span>` : ''}</h2><pre style="white-space:pre-wrap;font-family:Tahoma,Arial;font-size:13px;line-height:1.8;color:#f1f5f9;margin:0">${escapeHtmlText(m.content || '')}</pre></section>`
    })
    .join('\n')
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtmlText(title)}</title></head><body style="background:#070a12;color:#e2e8f0;font-family:Tahoma,Arial;margin:24px auto;max-width:860px;padding:0 16px"><h1 style="font-size:20px">${escapeHtmlText(title)}</h1><p style="color:#94a3b8;font-size:12px">تاريخ التصدير: ${escapeHtmlText(new Date().toLocaleString('ar'))}</p>${rows}</body></html>`
}

const STOP_WORDS = new Set([
  'في', 'من', 'إلى', 'على', 'أن', 'إن', 'ما', 'لا', 'هو', 'هي', 'كان', 'مع', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'عن', 'بعد', 'عند', 'لدى', 'بين', 'غير', 'كل', 'أي', 'أو', 'و', 'ثم', 'حتى', 'إذا', 'لكن', 'بل', 'قد', 'لقد', 'لم', 'لن', 'له', 'لها', 'به', 'بها', 'فيه', 'فيها', 'عليه', 'عليها', 'منه', 'منها', 'أنا', 'نحن', 'أنت', 'هو', 'هي',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'have', 'has', 'not', 'but', 'can', 'all', 'any', 'its', 'it', 'is', 'to', 'of', 'in', 'a', 'an',
])

export function splitSentences(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim()
  if (!cleaned) return []
  const parts = cleaned.match(/[^.!?؛؛\n]+[.!?؛؛]?/g) || [cleaned]
  return parts.map((s) => s.trim()).filter((s) => s.length >= 12)
}

export function frequentWords(text, limit = 15, minLen = 3) {
  const counts = new Map()
  const words = String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
  for (const raw of words) {
    const w = raw.trim()
    if (w.length < minLen || STOP_WORDS.has(w) || /^\d+$/.test(w)) continue
    counts.set(w, (counts.get(w) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, 'ar'))
    .slice(0, Math.max(1, Math.min(60, Number(limit) || 15)))
}

export function extractiveSummary(text, maxSentences = 5) {
  const sentences = splitSentences(text)
  if (!sentences.length) return ''
  const freq = new Map()
  for (const { word, count } of frequentWords(text, 500)) freq.set(word, count)
  const scored = sentences.map((sentence, index) => {
    const words = sentence.toLowerCase().match(/[\p{L}]+/gu) || []
    const score = words.reduce((sum, w) => sum + (freq.get(w) || 0), 0) / Math.max(1, Math.sqrt(words.length))
    return { sentence, index, score }
  })
  const picked = scored
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.min(12, Number(maxSentences) || 5)))
    .sort((a, b) => a.index - b.index)
  return picked.map((p) => p.sentence).join(' ')
}

export function readabilityEstimate(text) {
  const sentences = splitSentences(text)
  const words = String(text || '').match(/[\p{L}\p{N}]+/gu) || []
  const avgSentence = sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0
  const avgWordLen = words.length ? Math.round((words.reduce((a, w) => a + w.length, 0) / words.length) * 10) / 10 : 0
  const level = avgSentence <= 14 && avgWordLen <= 5.5 ? 'سهل — جمل قصيرة وكلمات مباشرة'
    : avgSentence <= 24 ? 'متوسط — مناسب لمعظم القراء'
    : 'كثيف — جمل طويلة، يحتاج شرحًا أو تقسيمًا'
  return { sentences: sentences.length, words: words.length, avgSentenceWords: avgSentence, avgWordLength: avgWordLen, level }
}

export function detectVideoEffect(text) {
  const t = String(text || '').toLowerCase()
  if (/مطر|rain|عاصفة|storm|برق/.test(t)) return 'rain'
  if (/ثلج|snow|شتاء|جليد|ice/.test(t)) return 'snow'
  if (/بحر|أمواج|شاطئ|محيط|sea|wave|ocean|beach/.test(t)) return 'waves'
  if (/يراعات|firefl|نار.*متطاير|شرر/.test(t)) return 'fireflies'
  if (/غابة|أوراق|خريف|forest|leaves|nature|طبيعة/.test(t)) return 'leaves'
  if (/نجوم|ليل|قمر|فضاء|سماء|star|night|moon|space|galaxy/.test(t)) return 'stars'
  return 'dust'
}

export function subnetInfo(ip, prefix) {
  const parts = String(ip || '').trim().split('.').map((p) => Number(p.trim()))
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) throw new Error('أدخل عنوان IPv4 صحيحًا مثل 192.168.1.20')
  const bits = Math.trunc(Number(prefix))
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) throw new Error('بادئة CIDR يجب أن تكون بين 0 و32')
  const ipNum = ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
  const maskNum = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  const network = (ipNum & maskNum) >>> 0
  const broadcast = (network | (~maskNum >>> 0)) >>> 0
  const toIp = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
  const total = 2 ** (32 - bits)
  return {
    ip: parts.join('.'),
    prefix: bits,
    mask: toIp(maskNum),
    network: toIp(network),
    broadcast: toIp(broadcast),
    firstHost: total > 2 ? toIp(network + 1) : toIp(network),
    lastHost: total > 2 ? toIp(broadcast - 1) : toIp(broadcast),
    totalHosts: total,
    usableHosts: Math.max(0, total - 2),
  }
}

export function convertPath(path, to = 'posix') {
  const s = String(path || '').trim()
  if (!s) return ''
  if (to === 'windows') return s.replace(/\//g, '\\')
  return s.replace(/\\/g, '/')
}

export function passwordStrength(password) {
  const pw = String(password || '')
  const tips = []
  let score = 0
  if (pw.length >= 8) score += 1; else tips.push('اجعل الطول 12 حرفًا على الأقل')
  if (pw.length >= 14) score += 1
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1; else tips.push('امزج الحروف الصغيرة والكبيرة')
  if (/\d/.test(pw)) score += 1; else tips.push('أضف أرقامًا')
  if (/[^A-Za-z0-9]/.test(pw)) score += 1; else tips.push('أضف رمزًا مثل ! أو #')
  const hasSeq = /(012|123|234|345|456|567|678|789|abc|bcd|cde|qwe|asd)/i.test(pw)
  if (hasSeq) { score = Math.max(0, score - 1); tips.push('تجنّب التسلسلات المتوقعة مثل 123 أو abc') }
  if (/password|admin|1234|qwerty|letmein/i.test(pw)) { score = Math.max(0, score - 2); tips.push('كلمة شائعة جدًا — ستُخترق بسرعة') }
  let pool = 0
  if (/[a-z]/.test(pw)) pool += 26
  if (/[A-Z]/.test(pw)) pool += 26
  if (/\d/.test(pw)) pool += 10
  if (/[^A-Za-z0-9]/.test(pw)) pool += 33
  const entropy = pool > 0 && pw.length ? Math.round(pw.length * Math.log2(pool)) : 0
  const label = score <= 1 ? 'ضعيفة جدًا' : score === 2 ? 'ضعيفة' : score === 3 ? 'متوسطة' : score === 4 ? 'قوية' : 'ممتازة'
  return { score: Math.min(5, score), label, entropyBits: entropy, tips }
}

const DANGEROUS_EXTENSIONS = new Set(['exe', 'scr', 'bat', 'cmd', 'ps1', 'vbs', 'js', 'jar', 'msi', 'dll', 'com', 'pif', 'hta', 'reg', 'lnk', 'iso', 'img', 'bin', 'run', 'sh'])

export function fileExtensionRisk(fileName) {
  const name = String(fileName || '').trim()
  const extMatch = name.match(/\.([a-zA-Z0-9]{1,10})$/)
  const ext = extMatch ? extMatch[1].toLowerCase() : ''
  const doubleExt = /\.[a-z0-9]{1,10}\.[a-z0-9]{1,10}$/i.test(name)
  const dangerous = DANGEROUS_EXTENSIONS.has(ext)
  return {
    ext: ext || '—',
    dangerous,
    doubleExtension: doubleExt,
    verdict: dangerous ? 'خطير — ملفات تنفيذية قد تُشغّل برامج عند فتحها' : doubleExt ? 'تنبيه — امتداد مزدوج قد يُخفي نوع الملف الحقيقي' : ext ? 'آمن نسبيًا — تحقق من المصدر دائمًا' : 'بلا امتداد',
  }
}

export function safeFileName(name) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120)
  return cleaned || 'file'
}

export function modelSizeGB(paramsBillion, bitsPerWeight) {
  const p = Number(paramsBillion) || 0
  const b = Number(bitsPerWeight) || 16
  return Math.round(((p * b) / 8) * 100) / 100
}

export function kvCacheGB({ layers = 32, hiddenDim = 4096, contextTokens = 8192, dtypeBytes = 2, kvRatio = 1 } = {}) {
  const bytes = 2 * (Number(layers) || 0) * (Number(contextTokens) || 0) * (Number(hiddenDim) || 0) * (Number(dtypeBytes) || 2) * (Number(kvRatio) || 1)
  return Math.round((bytes / 1073741824) * 100) / 100
}

export function generationSeconds(tokens, tokensPerSecond) {
  const t = Number(tokens) || 0
  const s = Number(tokensPerSecond) || 0
  if (s <= 0) return null
  return Math.round((t / s) * 10) / 10
}

export function cloudMonthlyCost(hourlyUsd, hoursPerDay = 24) {
  const h = Number(hourlyUsd) || 0
  const perDay = Math.min(24, Math.max(0, Number(hoursPerDay) || 24))
  return { perDay: Math.round(h * perDay * 100) / 100, perMonth: Math.round(h * perDay * 30 * 100) / 100 }
}

export function fitAssessment({ modelGB = 0, ramGB = 0, vramGB = 0 } = {}) {
  const need = Number(modelGB) || 0
  const vram = Number(vramGB) || 0
  const ram = Number(ramGB) || 0
  if (need <= 0) return { verdict: 'أدخل حجم النموذج أولًا', level: 'unknown' }
  if (vram > 0 && need * 1.15 <= vram) return { verdict: 'مثالي — يعمل كاملًا على كرت الشاشة', level: 'ideal' }
  if (vram > 0 && need * 1.15 <= vram + ram * 0.6) return { verdict: 'مناسب جزئيًا — جزء على CPU وسيكون أبطأ', level: 'ok' }
  if (ram >= need * 1.25) return { verdict: 'يعمل على الذاكرة (CPU) — بطيء لكنه يعمل', level: 'reduced' }
  return { verdict: 'غير كافٍ — ستحتاج ذاكرة أكبر أو كمّية أصغر (quant أقل)', level: 'risk' }
}

export function parseHFModelRef(ref) {
  const s = String(ref || '').trim()
  const m = s.match(/(?:https?:\/\/huggingface\.co\/)?([\w.-]+)\/([\w.\-]+)(?:\/resolve\/[^/]+\/(.+))?/)
  if (!m) throw new Error('الصق رابط نموذج HuggingFace أو مرجعه بصيغة owner/model')
  const file = m[3] ? decodeURIComponent(m[3]) : ''
  const bitsMatch = file.match(/Q(\d+)(?:_|-|K)?/i)
  const paramMatch = `${m[1]} ${m[2]} ${file}`.match(/(\d+(?:\.\d+)?)\s*B\b/i)
  return {
    owner: m[1],
    model: m[2],
    file: file || '—',
    quantGuess: bitsMatch ? `Q${bitsMatch[1]}` : 'غير معروف من الاسم',
    paramsGuess: paramMatch ? `${paramMatch[1]}B` : 'غير مذكور في الاسم',
  }
}

export function greetingForHour(hour) {
  const h = Number(hour)
  if (h >= 5 && h < 12) return 'صباح الخير'
  if (h >= 12 && h < 17) return 'نهارك سعيد'
  if (h >= 17 && h < 21) return 'مساء الخير'
  return 'ليلة هادئة'
}

export function hijriToday(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  } catch {
    return ''
  }
}

const SECRET_PATTERNS = [
  { name: 'مفتاح API سري (sk-...)', re: /sk-[A-Za-z0-9_\-]{16,}/ },
  { name: 'رمز Google API (AIza...)', re: /AIza[0-9A-Za-z\-_]{20,}/ },
  { name: 'رمز GitHub (ghp_...)', re: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { name: 'JWT Web Token', re: /eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}/ },
  { name: 'متغير سرّي في الكود', re: /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/i },
]

export function analyzeProjectFiles(files) {
  const list = Array.isArray(files) ? files : []
  const perFile = list.map((f) => {
    const content = String(f.content || '')
    return {
      name: String(f.name || 'بدون اسم'),
      bytes: new TextEncoder().encode(content).length,
      lines: content ? content.split('\n').length : 0,
      content,
    }
  })
  const joined = perFile.map((f) => f.content).join('\n')
  const external = [...new Set([...joined.matchAll(/(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi)].map((m) => m[1]))]
  const insecure = external.filter((u) => u.toLowerCase().startsWith('http://'))
  const secretFindings = []
  for (const f of perFile) {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.re.test(f.content)) secretFindings.push({ file: f.name, type: pattern.name })
    }
  }
  const colors = [...new Set([...joined.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()))].slice(0, 40)
  const headings = [...joined.matchAll(/<h([1-3])[^>]*>(.*?)<\/h\1>/gi)].map((m) => ({ level: Number(m[1]), text: m[2].replace(/<[^>]+>/g, '').trim().slice(0, 80) })).filter((h) => h.text).slice(0, 30)
  const seo = {
    hasTitle: /<title[^>]*>[^<]+<\/title>/i.test(joined),
    hasMetaDescription: /<meta[^>]+name=["']description["']/i.test(joined),
    hasViewport: /<meta[^>]+name=["']viewport["']/i.test(joined),
    hasLang: /<html[^>]+lang=/i.test(joined),
  }
  const a11y = []
  for (const f of perFile) {
    const imgsNoAlt = (f.content.match(/<img\b(?![^>]*\balt=)[^>]*>/gi) || []).length
    if (imgsNoAlt) a11y.push(`${f.name}: صورة بلا نص بديل alt (${imgsNoAlt})`)
    const buttonsNoText = (f.content.match(/<button\b[^>]*>\s*<\/button>/gi) || []).length
    if (buttonsNoText) a11y.push(`${f.name}: زر بلا نص ظاهر (${buttonsNoText})`)
    const inputsNoLabel = (f.content.match(/<input\b(?![^>]*\baria-label=)[^>]*>/gi) || []).length
    if (inputsNoLabel) a11y.push(`${f.name}: ${inputsNoLabel} حقل إدخال بلا aria-label`)
  }
  const fileNames = new Set(perFile.map((f) => f.name.replace(/^\.\//, '')))
  const internalLinks = [...new Set([...joined.matchAll(/(?:href|src)\s*=\s*["']([^"'#]+)["']/gi)].map((m) => m[1]).filter((u) => !/^(https?:|\/\/|data:|mailto:|tel:|javascript:)/i.test(u) && !u.startsWith('#')))]
  const brokenInternal = internalLinks.filter((u) => {
    const clean = u.replace(/^\.\//, '').split(/[?#]/)[0]
    return clean && !fileNames.has(clean) && !/^[a-z]+:/i.test(clean)
  })
  const functions = (joined.match(/\bfunction\s+\w+\s*\(|const\s+\w+\s*=\s*(?:\([^)]*\)|[\w]+)\s*=>/g) || []).length
  return {
    totalFiles: perFile.length,
    totalBytes: perFile.reduce((a, f) => a + f.bytes, 0),
    totalLines: perFile.reduce((a, f) => a + f.lines, 0),
    perFile: perFile.map(({ name, bytes, lines }) => ({ name, bytes, lines })),
    external,
    insecure,
    secretFindings,
    colors,
    headings,
    seo,
    a11y,
    brokenInternal,
    functionCount: functions,
  }
}

export function minifyHtml(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
}

export function generateReadme(title, files) {
  const list = Array.isArray(files) ? files : []
  const names = list.map((f) => `- \`${f.name}\` (${String(f.content || '').split('\n').length} سطرًا)`).join('\n') || '- (لا ملفات بعد)'
  return `# ${String(title || 'مشروع AIOS')}\n\nوُدّلد هذا المشروع في استوديو AIOS.\n\n## الملفات\n\n${names}\n\n## التشغيل\n\nافتح \`index.html\` في المتصفح مباشرة، أو انشره على أي استضافة ثابتة.\n`
}

export function buildManifest(name, themeColor = '#10b981') {
  return JSON.stringify({
    name: String(name || 'AIOS App'),
    short_name: String(name || 'AIOS').slice(0, 12),
    start_url: '.',
    display: 'standalone',
    background_color: '#070A12',
    theme_color: themeColor,
    icons: [],
  }, null, 2)
}

export function buildRobotsTxt() {
  return 'User-agent: *\nAllow: /\n'
}

export function buildFaviconSvg(title) {
  const letter = escapeHtmlText(String(title || 'A').trim().charAt(0) || 'A')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#10b981"/><text x="32" y="44" font-family="Arial" font-size="34" font-weight="700" fill="#052e22" text-anchor="middle">${letter}</text></svg>`
}

export function buildDeployInfo(title, files) {
  const list = Array.isArray(files) ? files : []
  return JSON.stringify({
    app: String(title || 'AIOS App'),
    generatedAt: new Date().toISOString(),
    platform: 'AIOS Builder',
    files: list.map((f) => ({ name: f.name, bytes: new TextEncoder().encode(String(f.content || '')).length })),
  }, null, 2)
}

export function studyPlanDays(topic) {
  const t = String(topic || 'الموضوع').trim() || 'الموضوع'
  const days = [
    { title: 'فهم الأساسيات', tasks: [`اقرأ مقدمة ${t} ودوّن المصطلحات الجديدة`, 'حدّد الأسئلة التي لا تفهمها', '15 دقيقة مراجعة سريعة'] },
    { title: 'التعميق', tasks: [`ادرس النقاط الرئيسية في ${t} بأمثلة`, 'لخّص كل نقطة في سطر واحد', 'اصنع بطاقات للتعريفات'] },
    { title: 'التطبيق', tasks: ['حل 3 تطبيقات أو أمثلة بنفسك', 'اشرح الدرس بصوت مرتفع كأنك مدرس', 'دوّن الأخطاء المتكررة'] },
    { title: 'المراجعة الأولى', tasks: ['راجع البطاقات دون النظر للإجابات', 'أعد قراءة الملخص', 'اختبر نفسك بـ5 أسئلة'] },
    { title: 'التدريب المكثف', tasks: ['أسئلة بمستويات أعلى', 'وقت محدد لكل سؤال (مؤقت)', 'صحّح وراجع الحلول الصحيحة'] },
    { title: 'محاكاة اختبار', tasks: ['اختبار كامل بمؤقت 30 دقيقة', 'تصحيح ذاتي وتحديد نقاط الضعف', 'مراجعة مركّزة على الضعف'] },
    { title: 'التثبيت النهائي', tasks: ['مراجعة خفيفة للملخص والبطاقات', 'يوم شرح لزميل أو تسجيل صوتي', 'خطة تكرار متباعد: بعد يوم و3 أيام'] },
  ]
  return days.map((d, i) => ({ day: i + 1, ...d }))
}

export function comprehensionQuestions(text, limit = 5) {
  const terms = frequentWords(text, 30).slice(0, 8).map((f) => f.word)
  const templates = [
    (w) => `ما المقصود بـ«${w}»؟`,
    (w) => `لماذا يُعدّ «${w}» مهمًا في هذا الموضوع؟`,
    (w) => `اذكر مثالًا واحدًا على «${w}».`,
    (w) => `كيف يرتبط «${w}» ببقية الأفكار؟`,
    (w) => `ما الفرق الرئيسي المرتبط بـ«${w}»؟`,
  ]
  const out = []
  terms.forEach((w, i) => out.push(templates[i % templates.length](w)))
  return out.slice(0, Math.max(1, Math.min(10, Number(limit) || 5)))
}

export function definitionsFromText(text) {
  const out = []
  for (const line of String(text || '').split('\n')) {
    const t = line.trim()
    const m = t.match(/^([^:：\-—]{2,40})\s*[:：\-—]\s*(.{6,160})$/)
    if (m && !/^(https?|www)/i.test(m[1])) out.push({ term: m[1].trim(), definition: m[2].trim() })
  }
  return out.slice(0, 30)
}

export function timelineFromText(text) {
  const out = []
  for (const line of String(text || '').split('\n')) {
    const t = line.trim()
    const m = t.match(/\b(1[5-9]\d\d|20\d\d)\b/)
    if (m && t.length >= 12) out.push({ year: m[1], text: t.slice(0, 180) })
  }
  return out.sort((a, b) => Number(a.year) - Number(b.year)).slice(0, 30)
}

export function trueFalseFromText(text, limit = 6) {
  return splitSentences(text)
    .filter((s) => s.length >= 30 && s.length <= 180)
    .slice(0, Math.max(1, Math.min(15, Number(limit) || 6)))
    .map((s) => ({ statement: s.replace(/\s+/g, ' ').trim() }))
}

export function computeProjectScores(analysis) {
  if (!analysis) return null
  const seoChecks = [analysis.seo?.hasTitle, analysis.seo?.hasMetaDescription, analysis.seo?.hasViewport, analysis.seo?.hasLang]
  const seo = seoChecks.filter(Boolean).length * 25
  const a11y = Math.max(0, 100 - (analysis.a11y?.length || 0) * 18)
  const security = Math.max(0, (analysis.secretFindings?.length ? 15 : 100) - (analysis.insecure?.length || 0) * 12)
  const bytes = analysis.totalBytes || 0
  const perf = bytes < 100 * 1024 ? 100 : bytes < 300 * 1024 ? 85 : bytes < 800 * 1024 ? 65 : bytes < 2 * 1048576 ? 45 : 25
  const overall = Math.round((seo + a11y + security + perf) / 4)
  return { seo, a11y, security, perf, overall }
}
