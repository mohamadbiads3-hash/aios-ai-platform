/**
 * Builder generation protocol — pure helpers extracted from pages/Builder.jsx
 * so they can be unit-tested without React.
 *
 * Covers: the <<<FILE>>> output protocol (parseFiles), HTML composition for
 * the sandboxed preview (composeHtml), differential edits
 * (mergeProjectFiles), structural validation (validateProjectFiles),
 * boundary warnings, plan extraction, and imported-project validation.
 */

const START_RE = /<<<FILE\s+name="([^"]+)"\s*>>>/g

export function stripFence(text) {
  let c = String(text || '')
  const open = c.match(/^\s*```[a-zA-Z0-9+#._-]*[ \t]*\n?/)
  if (open) c = c.slice(open[0].length)
  c = c.replace(/\n?```\s*$/, '')
  return c
}

/**
 * Normalize a model-emitted file name into a safe relative project path.
 * Strips backslashes, absolute prefixes and `.`/`..` segments, replaces
 * unsafe characters, and rejects empty or over-long results. This closes
 * the gap where model output filenames were trusted verbatim while
 * imported projects were strictly validated.
 */
export function sanitizeFileName(name) {
  const raw = String(name || '').trim().replace(/\\/g, '/')
  const parts = raw
    .split('/')
    .map((part) => (/^[A-Za-z]:$/.test(part) ? '' : part.replace(/^\.+/, '').replace(/[^A-Za-z0-9_.\- ]/g, '_').replace(/\s+/g, '-')))
    .filter(Boolean)
  const safe = parts.join('/')
  return safe && safe.length <= 180 ? safe : ''
}

/** يغلق تلقائيًا الأقواس/الوسوم المبتورة في نهاية الملف المقطوع. */
export function autoCloseTruncated(content, fileName = '') {
  let c = String(content || '')
  if (/\.html?$/i.test(fileName)) {
    if (!/<\/html>/i.test(c) && /<html[\s>]/i.test(c)) c += '\n</body></html>'
  }
  if (/\.js$/i.test(fileName)) {
    const stack = []
    let inStr = null
    let esc = false
    const closeFor = { '{': '}', '(': ')', '[': ']' }
    for (let i = 0; i < c.length; i += 1) {
      const ch = c[i]
      if (esc) { esc = false; continue }
      if (ch === '\\') { esc = true; continue }
      if (inStr) { if (ch === inStr) inStr = null; continue }
      if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue }
      if (ch === '{' || ch === '(' || ch === '[') stack.push(ch)
      else if (ch === '}' || ch === ')' || ch === ']') {
        // أغلق حتى القوس المطابق بأعلى المكدّس
        for (let j = stack.length - 1; j >= 0; j -= 1) {
          if (closeFor[stack[j]] === ch) { stack.splice(j, 1); break }
        }
      }
    }
    if (inStr) c += inStr
    while (stack.length) c += closeFor[stack.pop()]
  }
  return c
}

export function parseFiles(text) {
  const src = String(text || '')
  const matches = [...src.matchAll(START_RE)]
  if (matches.length) {
    const out = []
    for (let i = 0; i < matches.length; i++) {
      const safeName = sanitizeFileName(matches[i][1])
      if (!safeName) continue
      const start = matches[i].index + matches[i][0].length
      const end = i + 1 < matches.length ? matches[i + 1].index : src.length
      let chunk = src.slice(start, end)
      const endIdx = chunk.indexOf('<<<END>>>')
      const complete = endIdx !== -1
      if (complete) chunk = chunk.slice(0, endIdx)
      // ملف مبتور (انتهى البث قبل <<<END>>>): استعدْه بدل حذفه كاملًا
      const recovered = complete ? stripFence(chunk) : autoCloseTruncated(stripFence(chunk), safeName)
      out.push({ name: safeName, content: recovered, complete, truncated: !complete })
    }
    // A model sometimes repeats a file; keep the last version only.
    const byName = new Map()
    for (const file of out) byName.set(file.name.toLowerCase(), file)
    return [...byName.values()]
  }
  const fences = [...src.matchAll(/```([a-zA-Z]*)[ \t]*\n?([\s\S]*?)(```|$)/g)]
  const html = fences.find((f) => /^html?$/i.test(f[1] || '') || /<(!doctype|html)/i.test(f[2] || ''))
  if (html) return [{ name: 'index.html', content: html[2], complete: !!html[3] }]
  if (/^\s*<(!doctype|html)/i.test(src)) return [{ name: 'index.html', content: src, complete: true }]
  return []
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectScriptSources(files) {
  const sources = []
  for (const f of files || []) {
    if (/\.js$/i.test(f.name)) sources.push({ name: f.name, code: String(f.content || '') })
  }
  for (const f of files || []) {
    if (!/\.html?$/i.test(f.name)) continue
    for (const m of String(f.content || '').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (m[1].trim()) sources.push({ name: f.name, code: m[1] })
    }
  }
  return sources
}

function definedFunctionNames(sources) {
  const defined = new Set()
  for (const { code } of sources) {
    for (const m of code.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) defined.add(m[1])
    for (const m of code.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) defined.add(m[1])
    for (const m of code.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)) defined.add(m[1])
  }
  return defined
}

function htmlIdSet(files) {
  const ids = new Set()
  for (const f of files || []) {
    if (!/\.html?$/i.test(f.name)) continue
    for (const m of String(f.content || '').matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) ids.add(m[1])
  }
  return ids
}

export function composeHtml(files) {
  const index = files.find((f) => /^index\.html?$/i.test(f.name)) || files.find((f) => /\.html?$/i.test(f.name))
  if (!index) return ''
  let html = index.content
  for (const f of files) {
    if (f === index || !f.content) continue
    if (/\.css$/i.test(f.name)) {
      const tag = `<style>\n${f.content}\n</style>`
      const linkRe = new RegExp(`<link[^>]*href=["']\\.?/?${escapeRe(f.name)}["'][^>]*>`, 'i')
      if (linkRe.test(html)) html = html.replace(linkRe, tag)
      else if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, `${tag}\n</head>`)
      else html = `${tag}\n${html}`
    } else if (/\.js$/i.test(f.name)) {
      const tag = `<script>\n${f.content}\n</script>`
      const scriptRe = new RegExp(`<script[^>]*src=["']\\.?/?${escapeRe(f.name)}["'][^>]*>\\s*</script>`, 'i')
      if (scriptRe.test(html)) html = html.replace(scriptRe, tag)
      else if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, `${tag}\n</body>`)
      else html += `\n${tag}`
    }
  }

  // ── Environment safety nets (deterministic, model-independent) ──
  // 1) Document essentials the model often forgets.
  if (/<head[^>]*>/i.test(html)) {
    if (!/<meta[^>]*charset/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => `${m}\n<meta charset="UTF-8">`)
    if (!/<meta[^>]*name=["']viewport/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => `${m}\n<meta name="viewport" content="width=device-width, initial-scale=1.0">`)
    if (!/rel=["']icon["']/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => `${m}\n<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>✨</text></svg>">`)
  }
  if (/<html(?![^>]*\blang\s*=)/i.test(html)) html = html.replace(/<html/i, '<html lang="ar" dir="rtl"')

  // 2) Placeholder elements for ids the JavaScript looks up but the HTML
  //    forgot to define — prevents null-reference crashes in generated apps.
  const scriptSources = collectScriptSources(files)
  const definedIds = htmlIdSet(files)
  const missingIds = []
  for (const { code } of scriptSources) {
    for (const m of code.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (!definedIds.has(m[1]) && !missingIds.includes(m[1])) missingIds.push(m[1])
    }
  }
  const appendBeforeBodyClose = (snippet) => {
    if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, () => `${snippet}\n</body>`)
    else html += `\n${snippet}`
  }
  if (missingIds.length) {
    appendBeforeBodyClose(missingIds.slice(0, 20).map((id) => `<div id="${id}" hidden></div>`).join('\n'))
  }

  // 3) No-op stubs for inline event handlers the model referenced but
  //    never defined — a defined function always wins (checked at runtime
  //    after the app scripts have executed).
  const definedFunctions = definedFunctionNames(scriptSources)
  const handlerNames = []
  for (const f of files) {
    if (!/\.html?$/i.test(f.name)) continue
    for (const m of String(f.content).matchAll(/\bon(?:click|change|input|submit|keyup|keydown)\s*=\s*["']\s*([A-Za-z_$][\w$]*)\s*\(/gi)) {
      if (!definedFunctions.has(m[1]) && !handlerNames.includes(m[1])) handlerNames.push(m[1])
    }
  }
  if (handlerNames.length) {
    const stubs = handlerNames.slice(0, 20).map((fn) => `try{if(typeof ${fn}==="undefined")window.${fn}=function(){}}catch(e){}`).join('')
    appendBeforeBodyClose(`<script>(function(){${stubs}})();</script>`)
  }

  return html
}

export function mergeProjectFiles(existing, changes) {
  const updates = new Map((changes || []).map((file) => [String(file.name).toLowerCase(), file]))
  const seen = new Set()
  const merged = (existing || []).map((file) => {
    const key = String(file.name).toLowerCase()
    const update = updates.get(key)
    seen.add(key)
    return update ? { name: file.name, content: update.content } : file
  })
  for (const file of changes || []) {
    const key = String(file.name).toLowerCase()
    if (!seen.has(key)) { merged.push(file); seen.add(key) }
  }
  return merged
}

/** Planned files (case-insensitive) that are absent from the available names. */
export function findMissingPlannedFiles(plannedNames, availableNames) {
  const available = new Set((availableNames || []).map((n) => String(n).trim().toLowerCase()))
  return (plannedNames || []).filter((name) => !available.has(String(name).trim().toLowerCase()))
}

/** Files the model started (<<<FILE>>> seen) but never closed with <<<END>>>. */
export function findIncompleteFiles(text) {
  return [...new Set(parseFiles(text).filter((f) => !f.complete).map((f) => f.name))]
}

export function validateImportedProject(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('يجب أن يكون جذر JSON كائناً.')
  if (data.app !== undefined && data.app !== 'ai-os-builder') throw new Error('مصدر ملف المشروع غير معروف.')
  if (!Array.isArray(data.files) || data.files.length === 0) throw new Error('الملف لا يحتوي قائمة ملفات مشروع.')
  const names = new Set()
  const files = data.files.map((file, index) => {
    if (!file || typeof file !== 'object' || Array.isArray(file)) throw new Error(`تعذّر التحقق من الملف رقم ${index + 1}.`)
    const safeName = typeof file.name === 'string' ? file.name.replace(/\\/g, '/') : ''
    const parts = safeName.split('/')
    if (!safeName || !parts.length || parts.some((part) => !part || part === '.' || part === '..' || part.startsWith('.') || !/^[A-Za-z0-9_.-]+$/.test(part)) || safeName.length > 180)
      throw new Error(`اسم الملف رقم ${index + 1} غير صالح أو يحتوي مساراً خطراً.`)
    const normalizedName = safeName.toLowerCase()
    if (names.has(normalizedName)) throw new Error(`الاسم مكرر: ${safeName}.`)
    names.add(normalizedName)
    if (typeof file.content !== 'string') throw new Error(`محتوى ${file.name} ليس نصاً صالحاً.`)
    return { name: safeName, content: file.content }
  })

  let messages = null
  if (data.messages !== undefined) {
    if (!Array.isArray(data.messages) || data.messages.length > 20) throw new Error('قائمة المحادثة غير صالحة أو طويلة أكثر من اللازم.')
    messages = data.messages.map((message) => {
      if (!message || typeof message !== 'object' || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || message.content.length > 24000)
        throw new Error('تحتوي المحادثة رسالة غير صالحة.')
      if (message.thinking !== undefined && (typeof message.thinking !== 'string' || message.thinking.length > 6000))
        throw new Error('يحتوي سجل التفكير رسالة غير صالحة.')
      return {
        id: `import_${Date.now()}_${Math.random().toString(16).slice(2)}`,
        role: message.role,
        content: message.content,
        ...(message.thinking ? { thinking: message.thinking } : {}),
        streaming: false,
      }
    })
  }
  return { files, messages }
}

export function getBoundaryWarnings(files) {
  const activeCode = files.filter((file) => /\.(?:html?|css|js|jsx|ts|tsx|mjs)$/i.test(file.name)).map((file) => file.content).join('\n')
  const warnings = []
  if (/(?:src|href)\s*=\s*["'](?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\//i.test(activeCode))
    warnings.push('يتضمن المشروع مورداً خارجياً؛ sandbox لا يمنع اتصالات الشبكة الصادرة أو تنفيذ شيفرات الجهات الخارجية.')
  if (files.some((file) => /\.(?:jsx|tsx|ts|mjs|cjs|vue|svelte|astro|php|py|sql|toml|ini|sh|bat|ps1|go|rs|java|c|h|cpp|hpp|cs|rb|swift|kt|scss|sass|less)$/i.test(file.name) || /(^|\/)package\.json$/i.test(file.name)) || /<script[^>]+type=["']module/i.test(activeCode))
    warnings.push('المعاينة المدمجة تشغّل HTML/CSS/JavaScript التقليدي فقط؛ لا تشغّل npm أو Vite ولا تحوّل JSX/TypeScript أو Vue/Svelte أو ملفات الخادم. ستبقى ملفات المصدر النصية قابلة للقراءة والتعديل، لكن لا يُضمن تشغيلها داخل المعاينة.')
  return warnings
}

export function extractPlan(text) {
  const raw = String(text || '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const o = JSON.parse(raw.slice(start, end + 1))
    if (!o || !Array.isArray(o.steps) || !o.steps.length) return null
    return {
      title: String(o.title || 'خطة البناء').slice(0, 120),
      summary: String(o.summary || '').slice(0, 420),
      steps: o.steps.map((x) => String(x).slice(0, 220)).slice(0, 10),
      files: Array.isArray(o.files) ? o.files.map((x) => String(x).slice(0, 60)).slice(0, 14) : [],
      design: String(o.design || '').slice(0, 320),
      needsWeb: !!o.needsWeb,
      searchQuery: String(o.searchQuery || '').slice(0, 200),
      risks: Array.isArray(o.risks) ? o.risks.map((x) => String(x).slice(0, 200)).slice(0, 5) : [],
      isEdit: !!o.isEdit,
    }
  } catch {
    return null
  }
}

function scriptSyntaxError(code, attrs) {
  const source = String(code || '')
  if (!source.trim()) return null
  if (/\bsrc\s*=/.test(attrs || '')) return null
  if (/type\s*=\s*["']module["']/i.test(attrs || '')) return null
  if (/^\s*(import|export)\s/m.test(source)) return null // module-style scripts are covered by boundary warnings
  try {
    // Parse-only check: the Function constructor compiles without running.
    new Function(source)
    return null
  } catch (err) {
    return err?.message || 'خطأ صياغة'
  }
}

export function validateProjectFiles(files, html) {
  const out = []
  if (!files.length) return out
  const hasIndex = files.some((f) => /^index\.html?$/i.test(f.name))
  if (!hasIndex) out.push({ tone: 'warn', text: 'لا يوجد index.html — المعاينة تحتاجه كنقطة بداية.' })
  for (const f of files) {
    if (!f.content.trim()) out.push({ tone: 'warn', text: `${f.name} فارغ — قد يكون النموذج لم يكمله.` })
    if (/(^|\s)(\.\.\.|…)(\s|$)/m.test(f.content) && f.content.length < 400)
      out.push({ tone: 'warn', text: `${f.name} يحتوي اختصاراً "..." بدل كود كامل.` })
    if (/\.html?$/i.test(f.name) && !/<\/html>/i.test(f.content))
      out.push({ tone: 'warn', text: `${f.name} لا يُغلق وسم </html> — تحقق من اكتمال الملف.` })
    if (/\.js$/i.test(f.name)) {
      const syntaxError = scriptSyntaxError(f.content, '')
      if (syntaxError) out.push({ tone: 'warn', text: `${f.name} يحتوي خطأ صياغة في JavaScript: ${String(syntaxError).slice(0, 140)}` })
    }
    if (/\.html?$/i.test(f.name)) {
      for (const m of String(f.content).matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const syntaxError = scriptSyntaxError(m[2], m[1])
        if (syntaxError) out.push({ tone: 'warn', text: `${f.name} سكربت مضمّن به خطأ صياغة: ${String(syntaxError).slice(0, 140)}` })
      }
    }
  }
  for (const f of files) {
    if (!/\.html?$/i.test(f.name)) continue
    const refs = [...f.content.matchAll(/(?:href|src)=["']\.?\/?([\w./-]+\.(?:css|js))["']/gi)].map((m) => m[1])
    for (const r of refs) {
      if (!files.some((x) => x.name.toLowerCase() === r.toLowerCase())) out.push({ tone: 'warn', text: `${f.name} يشير إلى ${r} وهو غير موجود — أضفه أو اطلب من المساعد إنشاءه.` })
    }
  }
  // Cross-reference integrity: JS element lookups and inline handlers must
  // resolve against the generated HTML — a frequent silent failure in
  // model-written apps (buttons that do nothing, renderers that throw).
  const htmlFiles = files.filter((f) => /\.html?$/i.test(f.name))
  const htmlIds = new Set()
  for (const f of htmlFiles) {
    for (const m of String(f.content).matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) {
      if (htmlIds.has(m[1])) out.push({ tone: 'warn', text: `${f.name} يحتوي معرّفًا مكررًا: ${m[1]}` })
      htmlIds.add(m[1])
    }
  }
  const scriptSources = collectScriptSources(files)
  const definedFunctions = definedFunctionNames(scriptSources)
  for (const { name, code } of scriptSources) {
    for (const m of code.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (!htmlIds.has(m[1])) out.push({ tone: 'warn', text: `${name} يبحث عن عنصر #${m[1]} غير موجود في HTML` })
    }
  }
  for (const f of htmlFiles) {
    for (const m of String(f.content).matchAll(/\bon(?:click|change|input|submit|keyup|keydown)\s*=\s*["']\s*([A-Za-z_$][\w$]*)\s*\(/gi)) {
      if (!definedFunctions.has(m[1])) out.push({ tone: 'warn', text: `${f.name} يستدعي ${m[1]}() من حدث مضمّن لكنها غير معرّفة في JavaScript` })
    }
  }
  if (html && !/<body/i.test(html)) out.push({ tone: 'warn', text: 'المعاينة لا تحتوي وسم <body> — قد لا يظهر شيء.' })
  return out.slice(0, 12)
}

function countMatches(text, re) {
  return (String(text || '').match(re) || []).length
}

function escapeXml(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Small deterministic FNV-1a checksum used in deployment manifests (not cryptographic). */
export function fnv1aHash(text) {
  let hash = 0x811c9dc5
  const source = String(text || '')
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i) & 0xff
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * Extended deterministic audit for generated projects: accessibility basics,
 * responsiveness signals, SEO/meta completeness, likely secrets, and size /
 * external-resource metrics. Values that look secret are never echoed.
 */
export function auditProject(files, html = '') {
  const safeFiles = Array.isArray(files) ? files : []
  const allText = safeFiles.map((f) => String(f.content || '')).join('\n')
  const htmlText = [html || '', ...safeFiles.filter((f) => /\.html?$/i.test(f.name)).map((f) => f.content || '')].join('\n')
  const labelFors = new Set([...htmlText.matchAll(/<label[^>]*\bfor\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]))
  let images = 0
  let imagesWithoutAlt = 0
  for (const m of htmlText.matchAll(/<img\b[^>]*>/gi)) {
    images += 1
    if (!/\balt\s*=/i.test(m[0])) imagesWithoutAlt += 1
  }
  let controls = 0
  let unlabeledControls = 0
  for (const m of htmlText.matchAll(/<(input|select|textarea)\b[^>]*>/gi)) {
    const tag = m[0]
    if (/\btype\s*=\s*["']hidden["']/i.test(tag)) continue
    controls += 1
    const id = (tag.match(/\bid\s*=\s*["']([^"']+)["']/i) || [])[1] || ''
    if (!/\b(aria-label|aria-labelledby|title)\s*=/i.test(tag) && !(id && labelFors.has(id))) unlabeledControls += 1
  }
  let buttons = 0
  let emptyButtons = 0
  for (const m of htmlText.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    buttons += 1
    const text = String(m[2] || '').replace(/<[^>]+>/g, '').trim()
    if (!text && !/\b(aria-label|aria-labelledby|title)\s*=/i.test(m[1] || '')) emptyButtons += 1
  }
  const externalHosts = new Set()
  for (const m of allText.matchAll(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/([^/"'\s]+)/gi)) externalHosts.add(m[1].toLowerCase())
  for (const m of allText.matchAll(/url\(\s*["']?(?:https?:)?\/\/([^)"'\s]+)/gi)) externalHosts.add(m[1].toLowerCase())
  const secretPatterns = [
    /service_role/gi,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
    /AKIA[0-9A-Z]{16}/g,
    /ghp_[A-Za-z0-9]{30,}/g,
    /sk-[A-Za-z0-9_-]{20,}/g,
    /(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*["'][^"'\n]{12,}["']/gi,
  ]
  const secretHits = secretPatterns.reduce((sum, re) => sum + countMatches(allText, re), 0)
  const mediaQueries = countMatches(allText, /@media\b/g)
  const fluidSignals = countMatches(allText, /\b(?:clamp|minmax)\s*\(|\d(?:\.\d+)?(?:vw|dvw|svw)\b|\b(?:sm|md|lg|xl):/g)
  const metrics = {
    files: safeFiles.length,
    lines: safeFiles.reduce((sum, f) => sum + String(f.content || '').split('\n').length, 0),
    bytes: safeFiles.reduce((sum, f) => sum + new TextEncoder().encode(String(f.content || '')).length, 0),
    externalResources: externalHosts.size,
    externalHosts: [...externalHosts].slice(0, 8),
    images,
    imagesWithoutAlt,
    controls,
    unlabeledControls,
    buttons,
    emptyButtons,
    inlineStyles: countMatches(htmlText, /\sstyle\s*=/gi),
    inlineHandlers: countMatches(htmlText, /\son(?:click|change|input|submit|keyup|keydown)\s*=/gi),
    consoleLogs: countMatches(allText, /\bconsole\.(?:log|debug|trace)\s*\(/g),
    mediaQueries,
    fluidSignals,
    hasViewport: /<meta[^>]*name=["']viewport/i.test(htmlText),
    hasTitle: /<title[^>]*>\s*[^<]+<\/title>/i.test(htmlText),
    hasMetaDescription: /<meta[^>]*name=["']description["'][^>]*content=["'][^"']+/i.test(htmlText),
    secretHits,
  }
  const rows = [
    {
      id: 'accessibility-basics',
      label: 'إتاحة أساسية (نص بديل وتسميات وأزرار)',
      status: imagesWithoutAlt || unlabeledControls || emptyButtons ? 'fail' : 'pass',
      detail: imagesWithoutAlt
        ? `${imagesWithoutAlt} صورة بلا alt`
        : unlabeledControls
          ? `${unlabeledControls} حقل إدخال بلا تسمية أو aria-label`
          : emptyButtons
            ? `${emptyButtons} زر بلا نص أو aria-label`
            : `صور ${images} · حقول ${controls} · أزرار ${buttons} — بلا عناصر مكسورة التسمية`,
    },
    {
      id: 'responsive-basics',
      label: 'أساسيات التجاوب مع الشاشات',
      status: metrics.hasViewport && (mediaQueries > 0 || fluidSignals > 0) ? 'pass' : metrics.hasViewport ? 'warn' : 'fail',
      detail: !metrics.hasViewport
        ? 'لا يوجد meta viewport في المصدر أو المعاينة المُركّبة'
        : mediaQueries || fluidSignals
          ? `viewport موجود · ${mediaQueries} استعلام وسائط · ${fluidSignals} إشارة مرنة`
          : 'viewport موجود لكن بلا @media أو وحدات/كلاسات مرنة ظاهرة',
    },
    {
      id: 'seo-meta',
      label: 'عنوان ووصف الصفحة',
      status: metrics.hasTitle && metrics.hasMetaDescription ? 'pass' : metrics.hasTitle || metrics.hasMetaDescription ? 'warn' : 'fail',
      detail: `title ${metrics.hasTitle ? 'موجود' : 'مفقود'} · meta description ${metrics.hasMetaDescription ? 'موجود' : 'مفقود'}`,
    },
    {
      id: 'secrets-scan',
      label: 'فحص أسرار ظاهرة في ملفات الواجهة',
      status: secretHits ? 'fail' : 'pass',
      detail: secretHits ? `وُجدت ${secretHits} إشارة محتملة لسر — أزلها من الواجهة وانقلها للخادم` : 'لا إشارات ظاهرة لمفاتيح أو أسرار',
    },
    {
      id: 'external-resources',
      label: 'الموارد الخارجية',
      status: externalHosts.size ? 'warn' : 'pass',
      detail: externalHosts.size ? `${externalHosts.size} مضيف خارجي: ${[...externalHosts].slice(0, 4).join('، ')}` : 'لا موارد خارجية — يعمل ذاتياً',
    },
  ]
  return { rows, metrics }
}

/**
 * Build a deploy-ready file bundle description: existing project files plus
 * only missing README/manifest/favicon/robots and a checksum manifest.
 * Existing user files are never overwritten.
 */
export function buildDeploymentBundle(files, { name = 'AIOS App', exportedAt = new Date().toISOString() } = {}) {
  const safeFiles = (Array.isArray(files) ? files : []).map((f) => ({ name: String(f.name || ''), content: String(f.content || '') })).filter((f) => f.name)
  const cleanName = String(name || 'AIOS App').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'AIOS App'
  const existing = new Set(safeFiles.map((f) => f.name.toLowerCase()))
  const additions = []
  const initials = (cleanName.replace(/[^A-Za-z0-9\u0600-\u06FF ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('') || 'A').toUpperCase()
  if (!existing.has('readme-aios.md')) {
    additions.push({
      name: 'README-AIOS.md',
      content: `# ${cleanName}\n\nتم إنشاء هذه الحزمة من AIOS Builder بتاريخ ${exportedAt}.\n\n## التشغيل محلياً\n\nافتح \`index.html\` مباشرة أو قدّم المجلد عبر أي خادم ملفات ثابت، مثال:\n\n\`\`\`bash\nnpx serve .\n\`\`\`\n\n## الملفات\n\n${safeFiles.map((f) => `- \`${f.name}\``).join('\n') || '- لا ملفات بعد'}\n\n## ملاحظات\n\n- هذه حزمة واجهة ثابتة؛ أي اتصال خادمي يحتاج إعداداته الخاصة ولا تُحفظ أسرار الخادم في الواجهة.\n- راجع \`deploy-info.json\` لقائمة الملفات وبصمات FNV-1a السريعة للتحقق من اكتمال النسخة (ليست بصمة تشفيرية).\n`,
    })
  }
  if (!existing.has('manifest.webmanifest')) {
    additions.push({
      name: 'manifest.webmanifest',
      content: `${JSON.stringify({ name: cleanName, short_name: cleanName.slice(0, 12), start_url: '.', scope: '.', display: 'standalone', background_color: '#f8f9fa', theme_color: '#2563eb', icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' }] }, null, 2)}\n`,
    })
  }
  if (!existing.has('favicon.svg')) {
    additions.push({
      name: 'favicon.svg',
      content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2563eb"/><text x="32" y="42" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="#fff" text-anchor="middle">${escapeXml(initials)}</text></svg>\n`,
    })
  }
  if (!existing.has('robots.txt')) additions.push({ name: 'robots.txt', content: 'User-agent: *\nAllow: /\n' })
  const bundled = [...safeFiles, ...additions]
  const manifest = {
    app: 'aios-deployment-bundle',
    name: cleanName,
    exportedAt,
    entry: safeFiles.some((f) => /^index\.html?$/i.test(f.name)) ? 'index.html' : (safeFiles.find((f) => /\.html?$/i.test(f.name))?.name || null),
    files: bundled.map((f) => ({ name: f.name, bytes: new TextEncoder().encode(f.content).length, fnv1a: fnv1aHash(f.content) })),
  }
  if (!existing.has('deploy-info.json')) additions.push({ name: 'deploy-info.json', content: `${JSON.stringify(manifest, null, 2)}\n` })
  return { files: [...safeFiles, ...additions], manifest, additions: additions.map((f) => f.name) }
}

/**
 * Mandatory quality gate for generated projects. Deterministic checks that
 * run regardless of model claims: structure (delegates to
 * validateProjectFiles), no fake placeholder imagery, no native dialogs,
 * no inline event handlers, and storage-key read/write consistency.
 * Returns per-check rows for the UI plus an overall verdict.
 */
export function qualityGate(files, html) {
  const rows = []
  const push = (id, label, ok, detail) => rows.push({ id, label, ok: Boolean(ok), detail })
  if (!files || !files.length) {
    push('structure', 'بنية سليمة (ملفات وروابط وصياغة وتكامل معرّفات)', false, 'لا ملفات بعد')
    return { rows, ok: false, okCount: 0, total: rows.length }
  }

  const structuralIssues = validateProjectFiles(files, html)
  push(
    'structure',
    'بنية سليمة (ملفات وروابط وصياغة وتكامل معرّفات)',
    structuralIssues.length === 0,
    structuralIssues.length ? `${structuralIssues.length} ملاحظة — الأولى: ${structuralIssues[0].text}` : 'لا ملاحظات هيكلية',
  )

  const allText = files.map((f) => String(f.content || '')).join('\n')
  push(
    'no-fake-images',
    'لا صور وهمية خارجية',
    !/via\.placeholder\.com|placehold\.co|picsum\.photos|loremflickr|placekitten/i.test(allText),
    /via\.placeholder\.com|placehold\.co|picsum\.photos|loremflickr|placekitten/i.test(allText)
      ? 'وُجدت روابط صور وهمية — استبدلها برسوم CSS/SVG مولّدة محليًا'
      : 'لا روابط صور وهمية',
  )

  const dialogCount = (allText.match(/\b(alert|confirm|prompt)\s*\(/g) || []).length
  push(
    'no-native-dialogs',
    'لا حوارات متصفح (alert/confirm/prompt)',
    dialogCount === 0,
    dialogCount ? `وُجدت ${dialogCount} استدعاءات — استخدم تنبيهات داخل واجهة التطبيق` : 'لا استدعاءات حوار',
  )

  let inlineHandlerCount = 0
  for (const f of files) {
    if (!/\.html?$/i.test(f.name)) continue
    inlineHandlerCount += (String(f.content || '').match(/\bon(?:click|change|input|submit|keyup|keydown)\s*=/gi) || []).length
  }
  push(
    'no-inline-handlers',
    'لا أحداث مضمّنة (onclick=...)',
    inlineHandlerCount === 0,
    inlineHandlerCount ? `${inlineHandlerCount} حدث مضمّن — اربط الأحداث عبر addEventListener في JavaScript` : 'كل الربط عبر JavaScript',
  )

  const writtenKeys = new Set()
  const readKeys = new Set()
  for (const { code } of collectScriptSources(files)) {
    for (const m of code.matchAll(/localStorage\.setItem\(\s*['"]([^'"]+)['"]/g)) writtenKeys.add(m[1])
    for (const m of code.matchAll(/localStorage\.getItem\(\s*['"]([^'"]+)['"]/g)) readKeys.add(m[1])
  }
  const unwrittenReads = [...readKeys].filter((k) => !writtenKeys.has(k))
  push(
    'storage-keys',
    'مفاتيح تخزين متناسقة قراءة/كتابة',
    unwrittenReads.length === 0,
    unwrittenReads.length ? `مفاتيح تُقرأ ولا تُكتب أبدًا: ${unwrittenReads.join('، ')}` : 'كل المفاتيح المقروءة تُكتب من التطبيق نفسه',
  )

  for (const row of auditProject(files, html).rows) {
    if (row.id === 'external-resources') continue // informational: CDN/fonts are allowed by design
    push(row.id, row.label, row.status === 'pass', row.detail)
  }

  const okCount = rows.filter((r) => r.ok).length
  return { rows, ok: okCount === rows.length, okCount, total: rows.length }
}

/* ─── تطوير ضخم للمنشئ: خطة احترافية + بوابة جودة موسعة + SEO/PWA ─── */

/** كلمات دالة على صفحات/أقسام متعددة تستحق ملفات منفصلة. */
const MULTI_PAGE_RE = /(متجر|موقع|منصة|لوحة|نظام|إدارة|تجارة|عيادة|مدرسة|كورس|دورة|حجز|طلبات|منتجات|أسعار|تواصل|رئيسية|صفحات|أقسام|أكواد|لوحة تحكم|dashboard|store|shop|platform|admin|booking)/i

/**
 * يخمّن بنية الملفات من وصف الطلب — **بلا أي حد على العدد**: كل ما يحتاجه
 * الطلب يُبنى (حتى 24 ملفًا كحد أمان تقني ضد الانفجار، لا حد منتج).
 * الألوان والتصميم: حر تمامًا حسب الطلب — لا لوحة مفروضة ولا أسلوب إلزامي.
 */
export function inferProjectStructure(prompt, { isEdit = false, paletteId = null } = {}) {
  const p = String(prompt || '')
  const multi = MULTI_PAGE_RE.test(p)
  const game = /(لعبة|game|ثعبان|snake|سباق|مغامرة)/i.test(p)
  const has = (re) => re.test(p)
  const files = ['index.html', 'style.css']
  const add = (f) => { if (!files.includes(f)) files.push(f) }
  if (multi || p.length > 120) add('app.js')
  if (multi) add('data.js')
  if (game) add('game.js')
  if (has(/(بيانات|منتجات|أسعار|كتالوج|catalog|pricing)/i)) add('data.js')
  if (has(/(تواصل|اتصال|حجز|نموذج|form|contact|booking)/i)) add('app.js')
  if (has(/(بحث|تصفية|فلتر|filter|search)/i)) add('search.js')
  if (has(/(دخول|حساب|تسجيل|user|account|profile|ملف شخصي)/i)) add('auth.js')
  if (has(/(دفع|طلبات|checkout|payment|فاتورة|invoice)/i)) add('checkout.js')
  if (has(/(رسم|مخطط|بيانات|تحليلات|chart|analytics|dashboard)/i)) add('charts.js')
  if (has(/(صور|معرض|gallery|image)/i)) add('gallery.js')
  if (has(/(صوت|موسيقى|audio|music|تشغيل)/i)) add('audio.js')
  if (has(/(خرائط|موقع|location|map)/i)) add('map.js')
  if (has(/(إشعارات|تنبيه|notification|alert)/i)) add('notify.js')
  if (has(/(إعدادات|settings|تفضيلات)/i)) add('settings.js')
  if (has(/(اختبار|أسئلة|quiz|exam)/i)) add('quiz.js')
  if (has(/(حجز|مواعيد|booking|appointment)/i)) add('booking.js')
  if (has(/(رسائل|محادثة|chat|message)/i)) add('chat.js')
  if (has(/(تقويم|calendar|مواعيد)/i)) add('calendar.js')
  if (has(/(فواتير|invoice|receipt)/i)) add('invoice.js')
  const pages = []
  if (multi) pages.push('الرئيسية')
  if (has(/(منتجات|كتالوج|store|shop)/i)) pages.push('المنتجات/الكتالوج')
  if (has(/(حجز|مواعيد|booking)/i)) pages.push('الحجز')
  if (has(/(تواصل|اتصال|contact)/i)) pages.push('تواصل')
  if (has(/(حساب|ملف شخصي|profile|account)/i)) pages.push('الحساب')
  if (has(/(إعدادات|settings)/i)) pages.push('الإعدادات')
  if (game) pages.push('اللعبة')
  if (!pages.length) pages.push(multi ? 'أقسام متعددة حسب الطلب' : 'صفحة واحدة متكاملة حسب الطلب')
  return {
    // لا قصّ عند 6 — السقف التقني 24 ملفًا يحمي من انفجار الإخراج فقط
    files: [...new Set(files)].slice(0, 24),
    pages,
    isEdit,
    multiPage: multi,
    hasGame: game,
    paletteId: paletteId || null,
    assets: files.filter((f) => f.endsWith('.js') || f.endsWith('.css')),
    seo: true,
    pwa: true,
    rtl: /[\u0600-\u06FF]/.test(p),
  }
}

/** توجيهات بناء احترافية تُحقن في System Prompt (تُستخدم من Builder.jsx). */
export function professionalBuildInstructions(structure) {
  const s = structure || inferProjectStructure('')
  const lines = [
    'توجيهات بناء احترافية إضافية:',
    `- البنية المتوقعة: ${s.files.join('، ')} — ابنِ كل ملف كاملًا بوسوم <<<FILE>>>.`,
    `- الصفحات/الأقسام: ${(s.pages || []).join('، ')}.`,
    '- لا حد على عدد الملفات ولا على الألوان: أنشئ كل ملف يحتاجه الطلب، واختر الألوان والهوية بحرية كاملة حسب موضوع التطبيق وذوق المستخدم — لا لوحة مفروضة.',
    '- ابنِ تنقّلًا حقيقيًا بين الأقسام (SPA بأقسام تُبدّل بالحدث أو روابط صفحات منفصلة)، وكل زر/رابط يجب أن يغيّر الشاشة أو ينفّذ إجراءً حقيقيًا.',
    '- أضف <meta> للوصف وOpen Graph وtheme-color، ووسم <title> واضحًا بالعربية.',
    '- أضف manifest.webmanifest وfavicon.svg وservice worker بسيطًا (sw.js) يعمل في المعاينة دون أخطاء.',
    '- البيانات الأولية (منتجات/أسعار/محتوى) ضعها في data.js ككائنات واضحة، واربط الواجهة بها — لا تكتب بيانات مختلقة داخل HTML متناثرة.',
    '- أضف حالات: تحميل، فارغ، خطأ، نجاح لكل قائمة ونموذج.',
    '- أضف بحثًا/تصفية فورية حيث توجد قوائم، وترتيبًا عند الحاجة.',
    '- التخزين المحلي بمفتاح واحد واضح (JSON) مع استعادة عند الفتح.',
    '- اجعل الأزرار ≥44px، والتنقل بلوحة المفاتيح ممكنًا، واحترم prefers-reduced-motion.',
    '- كل مفتاح/نموذج يُنشأ يجب أن يكون مضمّنًا في index.html (روابط style/script) — لا ملفات يتيمة لا تُستدعى.',
  ]
  if (s.paletteId) {
    const pal = DESIGN_PALETTES.find((x) => x.id === s.paletteId)
    if (pal) {
      lines.push(`- لوحة ألوان مقترحة (قابلة للتعديل): خلفية ${pal.bg}، سطح ${pal.surface}، أساسي ${pal.primary}، مميز ${pal.accent}، نص ${pal.text}.`)
    }
  }
  return lines.join('\n')
}

/** فحوص «لا يعمل» الصارمة: أزرار بلا معالجات، حوارات متصفح، شاشات ميتة. */
export function functionalGate(files, html) {
  const rows = []
  const push = (id, label, ok, detail) => rows.push({ id, label, ok: Boolean(ok), detail })
  const allText = (files || []).map((f) => String(f.content || '')).join('\n')
  const htmlFiles = (files || []).filter((f) => /\.html?$/i.test(f.name))
  const jsText = (files || []).filter((f) => /\.js$/i.test(f.name)).map((f) => String(f.content || '')).join('\n')
  // كل زر له معالج؟ (addEventListener أو onclick مع دالة معرّفة أو submit)
  let deadButtons = 0
  let totalButtons = 0
  for (const f of htmlFiles) {
    for (const m of String(f.content).matchAll(/<button\b([^>]*)>/gi)) {
      totalButtons += 1
      const attrs = m[1] || ''
      const idM = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i)
      const hasInline = /\bon(click|change|input|submit)\s*=/i.test(attrs)
      const isSubmit = /type\s*=\s*["']submit["']/i.test(attrs)
      let handled = hasInline || isSubmit
      if (!handled && idM) {
        const id = idM[1]
        handled = jsText.includes(`getElementById('${id}')`)
          || jsText.includes(`getElementById("${id}")`)
          || jsText.includes(`getElementById(\`${id}\`)`)
          || jsText.includes(`'#${id}'`)
          || jsText.includes(`"#${id}"`)
          // مساعد شائع: $( 'id' ) أو document.querySelector('#id')
          || new RegExp(`\\$\\(\\s*['"]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]\\s*\\)`).test(jsText)
          || jsText.includes(`querySelector('#${id}')`)
          || jsText.includes(`querySelector("#${id}")`)
      }
      // أزرار مفاتيح/مجموعات مربوطة عبر querySelectorAll بالصنف أو data-*
      if (!handled) {
        const clsM = attrs.match(/class\s*=\s*["']([^"']+)["']/i)
        const dataM = attrs.match(/\bdata-([\w-]+)\s*=/i)
        if (clsM) {
          for (const cls of clsM[1].split(/\s+/).filter(Boolean)) {
            if (jsText.includes(`.${cls}`) && /addEventListener|forEach/.test(jsText)) { handled = true; break }
          }
        }
        if (!handled && dataM) {
          // أي محدّد يحتوي data-<name> مع ربط حدث في نفس الملف
          handled = jsText.includes(`data-${dataM[1]}`) && /addEventListener/.test(jsText)
        }
      }
      if (!handled) deadButtons += 1
    }
  }
  push('no-dead-buttons', 'لا أزرار ميتة (كل زر له معالج حقيقي)', totalButtons === 0 || deadButtons === 0, totalButtons === 0 ? 'لا أزرار في الصفحة' : deadButtons ? `${deadButtons} من ${totalButtons} زر بلا معالج — اربطه بـ addEventListener` : `كل الـ${totalButtons} زر مربوط بمعالج`)
  push('no-native-dialogs-strict', 'لا alert/confirm/prompt', !/\b(alert|confirm|prompt)\s*\(/.test(allText), /\b(alert|confirm|prompt)\s*\(/.test(allText) ? 'استخدم تنبيهات داخل التطبيق بدل حوارات المتصفح' : 'لا حوارات متصفح')
  // شاشات/روابط ميتة: a[href="#"] أو href="#id" غير موجود
  const ids = new Set([...allText.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]))
  let deadLinks = 0
  for (const m of allText.matchAll(/<a\b[^>]*href\s*=\s*["']#([^"']*)["']/gi)) {
    if (!m[1] || !ids.has(m[1])) deadLinks += 1
  }
  push('no-dead-links', 'لا روابط ميتة (#)', deadLinks === 0, deadLinks ? `${deadLinks} رابط يشير لهدف غير موجود` : 'كل الروابط تشير لأهداف موجودة')
  // كل script src موجود كملف؟
  const fileNames = new Set((files || []).map((f) => String(f.name || '').toLowerCase()))
  let missingScripts = 0
  for (const m of allText.matchAll(/<script[^>]+src\s*=\s*["']([^"']+)["']/gi)) {
    const src = m[1].split('?')[0].replace(/^\.\//, '').toLowerCase()
    if (/^https?:\/\//i.test(src)) continue
    if (!fileNames.has(src)) missingScripts += 1
  }
  push('scripts-exist', 'كل ملفات JS المربوطة موجودة', missingScripts === 0, missingScripts ? `${missingScripts} ملف JS مربوط غير موجود` : 'كل الروابط موجودة كملفات')
  // DOMContentLoaded أو defer على كل script داخلي؟
  push('dom-ready', 'تهيئة بعد تحميل DOM', /DOMContentLoaded|defer/.test(allText), /DOMContentLoaded|defer/.test(allText) ? 'مضبوطة' : 'اربط الأحداث داخل DOMContentLoaded أو ضع السكربت في آخر body')
  const okCount = rows.filter((r) => r.ok).length
  return { rows, ok: okCount === rows.length, okCount, total: rows.length }
}

/** فحوص جودة موسعة: SEO/PWA/أداء/إتاحة فوق الحارس الأساسي. */
export function extendedQualityGate(files, html) {
  const base = qualityGate(files, html)
  const rows = [...base.rows]
  const push = (id, label, ok, detail) => rows.push({ id, label, ok: Boolean(ok), detail })
  const allText = (files || []).map((f) => String(f.content || '')).join('\n')
  const names = new Set((files || []).map((f) => String(f.name || '').toLowerCase()))
  for (const row of functionalGate(files, html).rows) rows.push(row)
  push('title-meta', 'وسم عنوان ووصف SEO', /<title>[^<]{3,}<\/title>/i.test(allText) && /name=["']description["']/i.test(allText), /<title>/i.test(allText) ? 'العنوان موجود؛ أضف وصف meta.description' : 'أضف <title> و meta description')
  push('og-tags', 'وسوم Open Graph للمشاركة', /property=["']og:title["']/i.test(allText), /og:title/i.test(allText) ? 'موجودة' : 'أضف og:title و og:description')
  push('pwa-manifest', 'جاهزية PWA (manifest + أيقونة)', names.has('manifest.webmanifest') && names.has('favicon.svg'), names.has('manifest.webmanifest') ? 'البيان موجود' : 'أضف manifest.webmanifest و favicon.svg')
  push('viewport', 'منفذ عرض جوال viewport', /name=["']viewport["']/i.test(allText), /viewport/i.test(allText) ? 'موجود' : 'أضف meta viewport')
  push('semantic', 'وسوم دلالية (header/main/nav/footer)', /<(header|main|nav|footer)[\s>]/i.test(allText), /<(header|main|nav)[\s>]/i.test(allText) ? 'موجودة' : 'استخدم header/main/nav دلالية')
  push('alt-text', 'نص بديل للصور (alt)', !/<img(?![^>]*\balt=)[^>]*>/i.test(allText) || !/<img/i.test(allText), /<img/i.test(allText) ? 'تحقق من alt لكل صورة' : 'لا صور — ارسم بـ SVG/CSS')
  push('data-layer', 'طبقة بيانات منفصلة (data.js) عند الحاجة', !/(منتجات|أسعار|catalog|pricing)/i.test(allText) || names.has('data.js'), names.has('data.js') ? 'data.js موجود' : 'انقل البيانات الثابتة إلى data.js')
  push('no-external-secrets', 'لا مفاتيح سرية في الواجهة', !/service_role|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}/.test(allText), 'تحقق: لا مفاتيح في ملفات المشروع')
  push('touch-targets', 'أهداف لمس ≥44px', /44px|min-height:\s*4[4-9]px|min-height:\s*[5-9]\dpx/.test(allText), /44px/.test(allText) ? 'مضبوطة' : 'اضبط min-height للأزرار على 44px على الأقل')
  // بوابة «لا وهمي» الصارمة: نجاح مزيف أو دفع وهمي أو بيانات مختلقة مقدّمة كحقيقة
  const fakeSuccess = /(تم إرسال طلبك بنجاح|تم الدفع بنجاح|تم إتمام الطلب بنجاح|طلبك قيد التنفيذ|سنقوم بالشحن|سيصلك خلال|order (placed|confirmed) successfully|payment successful)/i.test(allText)
  push('no-fake-success', 'لا نجاح وهمي (طلب/دفع وهمي)', !fakeSuccess, fakeSuccess ? 'وُجدت رسالة نجاح طلب/دفع دون خادم حقيقي — اجعلها محلية صريحة («تم حفظ الطلب على جهازك») أو اربطها بخدمة حقيقية' : 'لا ادعاءات نجاح وهمية')
  const fakeData = /(منتجات وهمية|بيانات تجريبية|Lorem ipsum|lorem ipsum|John Doe|Jane Doe|مستخدم تجريبي|طلبات وهمية)/i.test(allText)
  push('no-fake-data', 'لا بيانات وهمية مقدّمة كحقيقية', !fakeData, fakeData ? 'أزل البيانات التجريبية أو وسِمها بوضوح كحالة عرض قابلة للمسح' : 'لا بيانات وهمية')
  const okCount = rows.filter((r) => r.ok).length
  return { rows, ok: okCount === rows.length, okCount, total: rows.length }
}

/** يضيف ملفات SEO/PWA الناقصة تلقائيًا دون لمس ملفات المستخدم. */
export function ensureSeoPwaFiles(files, { name = 'تطبيق AIOS' } = {}) {
  const safe = (Array.isArray(files) ? files : []).map((f) => ({ name: String(f.name || ''), content: String(f.content || '') })).filter((f) => f.name)
  const existing = new Set(safe.map((f) => f.name.toLowerCase()))
  const out = [...safe]
  const cleanName = String(name || 'تطبيق AIOS').replace(/\s+/g, ' ').trim().slice(0, 60) || 'تطبيق AIOS'
  if (!existing.has('manifest.webmanifest')) {
    out.push({ name: 'manifest.webmanifest', content: `${JSON.stringify({ name: cleanName, short_name: cleanName.slice(0, 12), start_url: '.', scope: '.', display: 'standalone', background_color: '#f8f9fa', theme_color: '#2563eb', lang: 'ar', dir: 'rtl', icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' }] }, null, 2)}\n` })
  }
  if (!existing.has('favicon.svg')) {
    const initials = (cleanName.replace(/[^A-Za-z0-9\u0600-\u06FF ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('') || 'A').toUpperCase()
    out.push({ name: 'favicon.svg', content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2563eb"/><text x="32" y="42" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="#fff" text-anchor="middle">${initials}</text></svg>\n` })
  }
  if (!existing.has('sw.js')) {
    out.push({ name: 'sw.js', content: `// AIOS service worker — تخزين مؤقت أساسي آمن للمعاينة والنشر\nconst CACHE = 'aios-app-v1';\nself.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html']).catch(() => {}))); self.skipWaiting(); });\nself.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });\nself.addEventListener('fetch', (e) => { if (e.request.method !== 'GET') return; e.respondWith(fetch(e.request).catch(() => caches.match(e.request))); });\n` })
  }
  if (!existing.has('robots.txt')) out.push({ name: 'robots.txt', content: 'User-agent: *\nAllow: /\n' })
  return out
}

/* ─── تقوية منشئ التطبيقات: لوحات تصميم + قوالب كاملة + اختيار النموذج الأقوى ─── */

export const DESIGN_PALETTES = [
  { id: 'emerald', label: 'زمردي ليلي', bg: '#f8f9fa', surface: '#ffffff', primary: '#10B981', accent: '#2DD4BF', text: '#E2E8F0', muted: '#94A3B8' },
  { id: 'ocean', label: 'محيطي', bg: '#f0f9ff', surface: '#0A1E33', primary: '#0EA5E9', accent: '#38BDF8', text: '#E0F2FE', muted: '#7DD3FC' },
  { id: 'sunset', label: 'غروب', bg: '#170B12', surface: '#241119', primary: '#F97316', accent: '#FB7185', text: '#FFF1E6', muted: '#FDBA74' },
  { id: 'violet', label: 'بنفسجي', bg: '#faf5ff', surface: '#1B1030', primary: '#8B5CF6', accent: '#E879F9', text: '#EDE9FE', muted: '#C4B5FD' },
  { id: 'sand', label: 'رملي دافئ', bg: '#171310', surface: '#241C16', primary: '#D97706', accent: '#F59E0B', text: '#F5EFE6', muted: '#D6C7B2' },
  { id: 'mono', label: 'أحادي حدّي', bg: '#ffffff', surface: '#171717', primary: '#FAFAFA', accent: '#A3A3A3', text: '#FAFAFA', muted: '#A3A3A3' },
]

export function generateDesignTokens(paletteId = 'emerald') {
  const p = DESIGN_PALETTES.find((x) => x.id === paletteId) || DESIGN_PALETTES[0]
  const css = `:root{
  --bg:${p.bg}; --surface:${p.surface}; --primary:${p.primary}; --accent:${p.accent}; --text:${p.text}; --muted:${p.muted};
  --radius:14px; --radius-lg:20px; --space:16px; --font:'Segoe UI',Tahoma,Arial,sans-serif;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font)}
.card{background:var(--surface);border:1px solid rgba(255,255,255,.08);border-radius:var(--radius-lg);padding:calc(var(--space)*1.25)}
.btn-primary{background:var(--primary);color:#fff;border:0;border-radius:var(--radius);padding:10px 18px;font-weight:700;cursor:pointer}
.btn-ghost{background:transparent;color:var(--text);border:1px solid rgba(255,255,255,.15);border-radius:var(--radius);padding:10px 18px;cursor:pointer}
input,textarea,select{background:var(--surface);color:var(--text);border:1px solid rgba(255,255,255,.12);border-radius:var(--radius);padding:10px 12px;width:100%}
.muted{color:var(--muted)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
`
  const tailwind = `// theme.extend.colors من لوحة «${p.label}»
module.exports = {
  theme: { extend: { colors: {
    bg: '${p.bg}', surface: '${p.surface}', primary: '${p.primary}', accent: '${p.accent}', ink: '${p.text}', muted: '${p.muted}',
  } } },
}`
  return { palette: p, css, tailwind }
}

export function pickBuilderModel(models, ramGB = 32) {
  const list = (Array.isArray(models) ? models : []).filter((m) => m && m.name)
  if (!list.length) return null
  const ram = Number(ramGB) || 32
  const estimateGB = (m) => {
    if (typeof m.size === 'number' && m.size > 1000000) return m.size / 1073741824
    const pm = String(m.name).toLowerCase().match(/(\d+(?:\.\d+)?)b/)
    return (pm ? Number(pm[1]) : 7) * 0.62
  }
  const scored = list.map((m) => {
    const name = String(m.name).toLowerCase()
    const pm = name.match(/(\d+(?:\.\d+)?)b/)
    const params = pm ? Number(pm[1]) : 7
    const estGB = Math.round(estimateGB(m) * 10) / 10
    let score = params
    if (name.includes('coder')) score += 100
    if (name.includes('qwen3')) score += 15
    if (name.includes('deepseek')) score += 10
    if (estGB > ram * 0.85) score -= 60
    else if (estGB > ram * 0.55) score -= 12
    return { name: m.name, params, estGB, score }
  }).sort((a, b) => b.score - a.score)
  const best = scored[0]
  return {
    ...best,
    fits: best.estGB <= ram * 0.85,
    reason: best.name.toLowerCase().includes('coder') ? 'نموذج برمجة متخصص هو الأقوى المتاح محليًا ضمن ذاكرة جهازك' : 'الأقوى المتاح محليًا ضمن ذاكرة جهازك',
  }
}

/**
 * قالب متجر حقيقي كامل منفصل الملفات — كل إجراء يعمل فعليًا، بلا alert،
 * وبلا بيانات وهمية: المنتجات فارغة ابتداءً ويضيفها صاحب المتجر من الواجهة.
 */
export function buildStoreTemplate({ shopName = 'متجري', currency = '₪' } = {}) {
  const name = String(shopName || 'متجري').replace(/[<>&"]/g, '').slice(0, 40) || 'متجري'
  const cur = String(currency || '₪').slice(0, 4)
  const index = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${name} — متجر إلكتروني عربي يعمل بالكامل داخل المتصفح">
<meta property="og:title" content="${name}">
<meta property="og:description" content="منتجاتك وسلتك محفوظة محليًا على جهازك">
<meta name="theme-color" content="#0b3d2e">
<title>${name}</title>
<link rel="stylesheet" href="style.css">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="favicon.svg">
</head>
<body>
<header class="topbar">
  <div class="brand"><span class="logo" aria-hidden="true">◆</span><span id="shopName">${name}</span></div>
  <nav class="nav" aria-label="التنقل الرئيسي">
    <button id="navShop" class="nav-btn is-active" type="button">المنتجات</button>
    <button id="navAdd" class="nav-btn" type="button">إضافة منتج</button>
    <button id="navCart" class="nav-btn" type="button">السلة <span id="cartCount" class="badge">0</span></button>
  </nav>
</header>

<main>
  <section id="viewShop" class="view">
    <div class="hero">
      <h1>أهلًا بك في <span id="heroName">${name}</span></h1>
      <p>تصفّح المنتجات، ابحث، وأضف إلى السلة — كل شيء يعمل فورًا ويُحفظ على جهازك.</p>
      <label class="search"><span>بحث</span><input id="searchInput" type="search" aria-label="بحث في المنتجات" placeholder="ابحث باسم المنتج…" autocomplete="off"></label>
    </div>
    <p id="shopEmpty" class="empty" hidden>لا منتجات بعد — أضف أول منتج من تبويب «إضافة منتج».</p>
    <div id="productGrid" class="grid" aria-live="polite"></div>
  </section>

  <section id="viewAdd" class="view" hidden>
    <h2>إضافة منتج جديد</h2>
    <form id="addForm" class="panel" novalidate>
      <div class="row">
        <label>اسم المنتج<input id="pName" aria-label="اسم المنتج" required maxlength="80" placeholder="مثال: عطر العنبر"></label>
        <label>السعر (${cur})<input id="pPrice" aria-label="سعر المنتج" type="number" min="0" step="0.01" required placeholder="0"></label>
      </div>
      <label>وصف قصير<input id="pDesc" aria-label="وصف المنتج" maxlength="180" placeholder="وصف مختصر للمنتج (اختياري)"></label>
      <label>الكمية المتوفرة<input id="pQty" aria-label="الكمية المتوفرة" type="number" min="0" step="1" value="1"></label>
      <p id="addError" class="error" role="alert" hidden></p>
      <button class="primary" type="submit">حفظ المنتج</button>
    </form>
  </section>

  <section id="viewCart" class="view" hidden>
    <h2>سلة المشتريات</h2>
    <p id="cartEmpty" class="empty">سلتك فارغة بعد — ارجع للمنتجات وأضف ما يعجبك.</p>
    <div id="cartList"></div>
    <div class="cart-foot">
      <div class="total">المجموع: <b id="cartTotal">0 ${cur}</b></div>
      <button id="checkoutBtn" class="primary" type="button">تأكيد الطلب</button>
      <button id="clearCartBtn" class="ghost" type="button">تفريغ السلة</button>
    </div>
    <p id="orderDone" class="success" role="status" hidden></p>
  </section>
</main>

<footer class="foot">بياناتك محفوظة محليًا على هذا الجهاز فقط (localStorage) — لا خادم ولا إرسال خارجي.</footer>
<script src="data.js"></script>
<script src="app.js"></script>
</body>
</html>
`
  const css = `:root{--bg:#f7f5f0;--surface:#ffffff;--ink:#1c2420;--muted:#68736d;--line:#e3ded2;--brand:#0b3d2e;--brand2:#14624a;--gold:#b08d57;--danger:#b42318;--radius:16px;--space:16px}
*{box-sizing:border-box}
body{margin:0;font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:var(--bg);color:var(--ink);line-height:1.7}
.topbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 18px;background:var(--brand);color:#fff}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;font-size:18px}
.logo{color:var(--gold)}
.nav{display:flex;gap:6px}
.nav-btn{min-height:44px;padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:transparent;color:#fff;font-weight:700;cursor:pointer}
.nav-btn.is-active{background:#fff;color:var(--brand)}
.badge{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:var(--gold);color:#1c2420;font-size:12px}
main{max-width:1080px;margin:0 auto;padding:20px 16px 40px}
.hero{background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;border-radius:20px;padding:28px;margin-bottom:18px}
.hero h1{margin:0 0 6px;font-size:28px}
.hero p{margin:0 0 14px;opacity:.92}
.search{display:flex;align-items:center;gap:10px;background:#fff;border-radius:12px;padding:8px 12px;color:var(--ink)}
.search input{flex:1;border:0;outline:0;font-size:15px;background:transparent}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:16px;display:flex;flex-direction:column;gap:8px}
.card h3{margin:0;font-size:17px}
.card .desc{color:var(--muted);font-size:13px;min-height:44px}
.price{color:var(--brand2);font-weight:800;font-size:18px}
.stock{font-size:12px;color:var(--muted)}
.primary{min-height:44px;padding:10px 18px;border:0;border-radius:12px;background:var(--brand);color:#fff;font-weight:800;cursor:pointer}
.primary:hover{background:var(--brand2)}
.ghost{min-height:44px;padding:10px 16px;border-radius:12px;border:1px solid var(--line);background:#fff;font-weight:700;cursor:pointer}
.small{min-height:44px;padding:9px 12px;border-radius:10px;border:1px solid var(--brand);background:#fff;color:var(--brand);font-weight:700;cursor:pointer}
.small:disabled{opacity:.45;cursor:not-allowed}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:18px;display:flex;flex-direction:column;gap:12px;max-width:640px}
.panel label{display:flex;flex-direction:column;gap:6px;font-weight:700;font-size:13px}
.panel input{border:1px solid var(--line);border-radius:10px;padding:11px 12px;font-size:15px}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.error{color:var(--danger);font-weight:700;margin:0}
.success{color:var(--brand2);font-weight:800;background:#e8f3ee;border:1px solid #bfe3d2;border-radius:12px;padding:12px 14px}
.empty{color:var(--muted);border:1px dashed var(--line);border-radius:12px;padding:16px;text-align:center;background:#fff}
.cart-item{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px}
.qty{display:flex;align-items:center;gap:8px}
.qty button{width:40px;height:40px;border-radius:10px;border:1px solid var(--line);background:#fff;font-size:17px;cursor:pointer}
.cart-foot{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:16px}
.total{font-size:18px;margin-inline-end:auto}
.foot{text-align:center;color:var(--muted);font-size:12px;padding:18px}
:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
@media (max-width:560px){.row2{grid-template-columns:1fr}.hero h1{font-size:23px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`
  const data = `// طبقة البيانات — عدّل المنتجات الافتراضية من هنا فقط (تُربط الواجهة بها تلقائيًا)
const SHOP = { name: ${JSON.stringify(name)}, currency: ${JSON.stringify(cur)} };
// فارغة ابتداءً: صاحب المتجر يضيف منتجاته من الواجهة (تُحفظ محليًا). لا بيانات وهمية.
const DEFAULT_PRODUCTS = [];
`
  const app = `// متجر ${name} — كل إجراء يعمل فعليًا ويُحفظ محليًا
(function () {
  'use strict';
  var KEY = 'aios-store-v1';
  var shop = (typeof SHOP !== 'undefined' && SHOP) ? SHOP : { name: 'متجري', currency: '₪' };
  var currency = shop.currency || '₪';
  var state = load();

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && Array.isArray(raw.products) && raw.products.length) return raw;
    } catch (e) { /* ignore */ }
    return { products: (typeof DEFAULT_PRODUCTS !== 'undefined' ? DEFAULT_PRODUCTS.slice() : []), cart: {} };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* quota */ }
  }
  function $(id) { return document.getElementById(id); }
  function money(n) { return Number(n || 0).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 }) + ' ' + currency; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function show(view) {
    ['Shop', 'Add', 'Cart'].forEach(function (v) {
      var el = $('view' + v);
      if (el) el.hidden = (v !== view);
      var nav = $('nav' + v);
      if (nav) nav.classList.toggle('is-active', v === view);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cartCount() {
    return Object.keys(state.cart).reduce(function (n, id) { return n + (state.cart[id] || 0); }, 0);
  }
  function cartTotal() {
    return Object.keys(state.cart).reduce(function (sum, id) {
      var p = state.products.find(function (x) { return String(x.id) === String(id); });
      return sum + (p ? p.price * state.cart[id] : 0);
    }, 0);
  }

  function renderShop() {
    var q = ($('searchInput') && $('searchInput').value || '').trim();
    var grid = $('productGrid');
    if (!grid) return;
    grid.innerHTML = '';
    var items = state.products.filter(function (p) {
      return !q || (p.name + ' ' + (p.desc || '')).indexOf(q) > -1;
    });
    $('shopEmpty').hidden = items.length > 0;
    items.forEach(function (p) {
      var card = document.createElement('article');
      card.className = 'card';
      card.innerHTML = '<h3></h3><p class="desc"></p><div class="price"></div><div class="stock"></div>';
      card.querySelector('h3').textContent = p.name;
      card.querySelector('.desc').textContent = p.desc || '';
      card.querySelector('.price').textContent = money(p.price);
      card.querySelector('.stock').textContent = 'المتوفر: ' + p.qty + ' قطعة';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'small';
      btn.textContent = p.qty > 0 ? 'أضف إلى السلة' : 'نفدت الكمية';
      btn.disabled = !(p.qty > 0);
      btn.addEventListener('click', function () { addToCart(p.id); });
      card.appendChild(btn);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'ghost';
      del.textContent = 'حذف المنتج';
      del.addEventListener('click', function () {
        state.products = state.products.filter(function (x) { return String(x.id) !== String(p.id); });
        delete state.cart[p.id];
        save(); renderShop(); renderCart();
      });
      card.appendChild(del);
      grid.appendChild(card);
    });
    $('cartCount').textContent = String(cartCount());
  }

  function addToCart(id) {
    var p = state.products.find(function (x) { return String(x.id) === String(id); });
    if (!p || p.qty <= 0) return;
    p.qty = Math.max(0, p.qty - 1);
    state.cart[id] = (state.cart[id] || 0) + 1;
    save(); renderShop(); renderCart();
  }

  function renderCart() {
    var list = $('cartList');
    if (!list) return;
    list.innerHTML = '';
    var ids = Object.keys(state.cart).filter(function (id) { return state.cart[id] > 0; });
    var empty = $('cartEmpty');
    if (empty) empty.hidden = ids.length > 0;
    ids.forEach(function (id) {
      var p = state.products.find(function (x) { return String(x.id) === String(id); });
      if (!p) return;
      var row = document.createElement('div');
      row.className = 'cart-item';
      row.innerHTML = '<div><b class="n"></b><div class="line-total"></div></div><div class="qty"><button type="button" class="minus" aria-label="إنقاص">−</button><span class="q"></span><button type="button" class="plus" aria-label="زيادة">+</button></div>';
      row.querySelector('.n').textContent = p.name;
      row.querySelector('.q').textContent = String(state.cart[id]);
      row.querySelector('.line-total').textContent = money(p.price * state.cart[id]);
      row.querySelector('.minus').addEventListener('click', function () {
        state.cart[id] = Math.max(0, state.cart[id] - 1);
        p.qty += 1;
        if (!state.cart[id]) delete state.cart[id];
        save(); renderShop(); renderCart();
      });
      row.querySelector('.plus').addEventListener('click', function () {
        if (p.qty <= 0) return;
        state.cart[id] += 1; p.qty -= 1;
        save(); renderShop(); renderCart();
      });
      list.appendChild(row);
    });
    var totalEl = $('cartTotal');
    if (totalEl) totalEl.textContent = money(cartTotal());
    var c = $('cartCount');
    if (c) c.textContent = String(cartCount());
  }

  function bind() {
    $('navShop').addEventListener('click', function () { show('Shop'); });
    $('navAdd').addEventListener('click', function () { show('Add'); });
    $('navCart').addEventListener('click', function () { show('Cart'); });
    var search = $('searchInput');
    if (search) search.addEventListener('input', renderShop);
    var form = $('addForm');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var nameEl = $('pName'), priceEl = $('pPrice'), descEl = $('pDesc'), qtyEl = $('pQty'), errEl = $('addError');
      var pname = (nameEl.value || '').trim();
      var price = Number(priceEl.value);
      var qty = parseInt(qtyEl.value || '1', 10);
      if (!pname) { errEl.textContent = 'أدخل اسم المنتج أولاً.'; errEl.hidden = false; nameEl.focus(); return; }
      if (!Number.isFinite(price) || price < 0) { errEl.textContent = 'أدخل سعرًا صحيحًا (0 أو أكثر).'; errEl.hidden = false; priceEl.focus(); return; }
      if (!Number.isInteger(qty) || qty < 0) { errEl.textContent = 'أدخل كمية صحيحة (0 أو أكثر).'; errEl.hidden = false; qtyEl.focus(); return; }
      errEl.hidden = true;
      state.products.unshift({ id: 'p_' + Date.now(), name: pname, price: price, desc: (descEl.value || '').trim(), qty: qty });
      save();
      form.reset();
      if (qtyEl) qtyEl.value = '1';
      renderShop(); renderCart();
      show('Shop');
    });
    var checkout = $('checkoutBtn');
    if (checkout) checkout.addEventListener('click', function () {
      if (!cartCount()) { var d = $('orderDone'); d.textContent = 'السلة فارغة — أضف منتجات أولًا.'; d.hidden = false; return; }
      var total = money(cartTotal());
      state.cart = {};
      save(); renderShop(); renderCart();
      var done = $('orderDone');
      done.textContent = 'تم تأكيد طلبك بمجموع ' + total + ' — شكرًا لتسوقك!';
      done.hidden = false;
    });
    var clear = $('clearCartBtn');
    if (clear) clear.addEventListener('click', function () {
      Object.keys(state.cart).forEach(function (id) {
        var p = state.products.find(function (x) { return String(x.id) === String(id); });
        if (p) p.qty += state.cart[id];
      });
      state.cart = {};
      save(); renderShop(); renderCart();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    renderShop();
    renderCart();
  });
})();
`
  return [
    { name: 'index.html', content: index },
    { name: 'style.css', content: css },
    { name: 'data.js', content: data },
    { name: 'app.js', content: app },
  ]
}

/** قالب أدوات يومية عامل: حاسبة + محوّل وحدات + ملاحظات محلية (بلا بيانات وهمية). */
export function buildToolsTemplate() {
  const index = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="أدوات يومية تعمل بالكامل داخل المتصفح: حاسبة، محوّل وحدات، ملاحظات">
<meta property="og:title" content="أدواتي اليومية">
<meta name="theme-color" content="#0f2a44">
<title>أدواتي اليومية</title>
<link rel="stylesheet" href="style.css">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="favicon.svg">
</head>
<body>
<header class="topbar">
  <div class="brand">أدواتي اليومية</div>
  <nav class="nav" aria-label="أقسام الأدوات">
    <button id="navCalc" class="nav-btn is-active" type="button">حاسبة</button>
    <button id="navConv" class="nav-btn" type="button">محول وحدات</button>
    <button id="navNotes" class="nav-btn" type="button">ملاحظاتي</button>
  </nav>
</header>
<main>
  <section id="viewCalc" class="view">
    <h1>حاسبة</h1>
    <div class="panel">
      <div id="calcDisplay" class="display" aria-live="polite">0</div>
      <div class="keys">
        <button type="button" data-k="C" class="key op">C</button>
        <button type="button" data-k="±" class="key op">±</button>
        <button type="button" data-k="%" class="key op">%</button>
        <button type="button" data-k="÷" class="key op">÷</button>
        <button type="button" data-k="7" class="key">7</button><button type="button" data-k="8" class="key">8</button><button type="button" data-k="9" class="key">9</button><button type="button" data-k="×" class="key op">×</button>
        <button type="button" data-k="4" class="key">4</button><button type="button" data-k="5" class="key">5</button><button type="button" data-k="6" class="key">6</button><button type="button" data-k="−" class="key op">−</button>
        <button type="button" data-k="1" class="key">1</button><button type="button" data-k="2" class="key">2</button><button type="button" data-k="3" class="key">3</button><button type="button" data-k="+" class="key op">+</button>
        <button type="button" data-k="0" class="key wide">0</button><button type="button" data-k="." class="key">.</button><button type="button" data-k="=" class="key eq">=</button>
      </div>
    </div>
  </section>

  <section id="viewConv" class="view" hidden>
    <h1>محول الوحدات</h1>
    <div class="panel">
      <label>القيمة<input id="convValue" aria-label="القيمة للتحويل" type="number" step="any" value="1"></label>
      <div class="row2">
        <label>من
          <select id="convFrom" aria-label="الوحدة المصدر">
            <option value="m">متر (m)</option><option value="km">كيلومتر (km)</option><option value="cm">سنتيمتر (cm)</option>
            <option value="kg">كيلوغرام (kg)</option><option value="g">غرام (g)</option><option value="l">لتر (L)</option><option value="ml">ملليلتر (ml)</option>
          </select>
        </label>
        <label>إلى
          <select id="convTo" aria-label="الوحدة الهدف">
            <option value="m">متر (m)</option><option value="km">كيلومتر (km)</option><option value="cm">سنتيمتر (cm)</option>
            <option value="kg">كيلوغرام (kg)</option><option value="g">غرام (g)</option><option value="l">لتر (L)</option><option value="ml">ملليلتر (ml)</option>
          </select>
        </label>
      </div>
      <p id="convOut" class="result" aria-live="polite"></p>
    </div>
  </section>

  <section id="viewNotes" class="view" hidden>
    <h1>ملاحظاتي</h1>
    <form id="noteForm" class="panel" novalidate>
      <label>ملاحظة جديدة<textarea id="noteText" aria-label="نص الملاحظة الجديدة" rows="3" required placeholder="اكتب ملاحظتك…"></textarea></label>
      <button class="primary" type="submit">حفظ الملاحظة</button>
    </form>
    <p id="notesEmpty" class="empty">لا ملاحظات بعد — اكتب أول ملاحظة أعلاه.</p>
    <div id="notesList"></div>
  </section>
</main>
<footer class="foot">تعمل بالكامل على جهازك — لا خادم ولا إرسال خارجي.</footer>
<script src="app.js"></script>
</body>
</html>
`
  const css = `:root{--bg:#eef2f7;--surface:#fff;--ink:#16202b;--muted:#5f6b78;--line:#d8e0ea;--brand:#0f2a44;--accent:#1677ff;--radius:16px}
*{box-sizing:border-box}
body{margin:0;font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:var(--bg);color:var(--ink)}
.topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px;background:var(--brand);color:#fff}
.brand{font-weight:800;font-size:18px}
.nav{display:flex;gap:6px;flex-wrap:wrap}
.nav-btn{min-height:44px;padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:transparent;color:#fff;font-weight:700;cursor:pointer}
.nav-btn.is-active{background:#fff;color:var(--brand)}
main{max-width:860px;margin:0 auto;padding:22px 16px 40px}
.view h1{margin:0 0 14px;font-size:24px}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:18px;display:flex;flex-direction:column;gap:12px}
.panel label{display:flex;flex-direction:column;gap:6px;font-weight:700;font-size:13px}
.panel input,.panel select,.panel textarea{border:1px solid var(--line);border-radius:10px;padding:11px 12px;font-size:15px;width:100%}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.display{background:#f8fafc;color:#7ee2a8;border-radius:12px;padding:18px;font-size:30px;font-weight:800;text-align:left;direction:ltr;min-height:68px;overflow:hidden}
.keys{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.key{min-height:52px;border-radius:12px;border:1px solid var(--line);background:#f4f7fb;font-size:19px;font-weight:700;cursor:pointer}
.key:hover{background:#e7eef8}
.key.op{background:#dbe7f5}
.key.eq{background:var(--accent);color:#fff}
.key.wide{grid-column:span 2}
.primary{min-height:44px;padding:10px 18px;border:0;border-radius:12px;background:var(--brand);color:#fff;font-weight:800;cursor:pointer}
.result{font-size:19px;font-weight:800;color:var(--brand);margin:0}
.empty{color:var(--muted);border:1px dashed var(--line);border-radius:12px;padding:16px;text-align:center;background:#fff}
.note{background:#fff;border:1px solid var(--line);border-radius:12px;padding:13px 15px;margin-top:10px}
.note p{margin:0 0 6px;white-space:pre-wrap}
.note small{color:var(--muted)}
.note .del{margin-top:8px;min-height:44px;padding:8px 14px;border-radius:10px;border:1px solid #e5a09a;background:#fff;color:#b42318;font-weight:700;cursor:pointer}
.foot{text-align:center;color:var(--muted);font-size:12px;padding:18px}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`
  const app = `(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function show(view) {
    ['Calc', 'Conv', 'Notes'].forEach(function (v) {
      var el = $('view' + v);
      if (el) el.hidden = (v !== view);
      var nav = $('nav' + v);
      if (nav) nav.classList.toggle('is-active', v === view);
    });
  }

  // الحاسبة
  var display = '0', stored = null, op = null, fresh = true;
  function renderCalc() { var el = $('calcDisplay'); if (el) el.textContent = display; }
  function calcKey(k) {
    if (k === 'C') { display = '0'; stored = null; op = null; fresh = true; }
    else if (k === '=') {
      if (op == null || stored == null) return;
      var a = Number(stored), b = Number(display), r;
      if (op === '+') r = a + b; else if (op === '−') r = a - b; else if (op === '×') r = a * b; else r = b === 0 ? NaN : a / b;
      display = Number.isFinite(r) ? String(Math.round(r * 1e10) / 1e10) : 'خطأ';
      stored = null; op = null; fresh = true;
    } else if (k === '±') { display = String(-Number(display || 0)); }
    else if (k === '%') { display = String(Number(display || 0) / 100); }
    else if (k === '+' || k === '−' || k === '×' || k === '÷') {
      if (op != null && stored != null && !fresh) { calcKey('='); }
      stored = display; op = k; fresh = true;
    } else if (k === '.') {
      if (fresh) { display = '0.'; fresh = false; }
      else if (display.indexOf('.') === -1) display += '.';
    } else {
      display = fresh || display === '0' ? k : display + k;
      fresh = false;
    }
    renderCalc();
  }

  // المحوّل
  var FACTORS = { m: ['length', 1], km: ['length', 1000], cm: ['length', 0.01], kg: ['mass', 1], g: ['mass', 0.001], l: ['volume', 1], ml: ['volume', 0.001] };
  function convert() {
    var out = $('convOut'); if (!out) return;
    var v = Number($('convValue').value);
    var from = FACTORS[$('convFrom').value], to = FACTORS[$('convTo').value];
    if (!Number.isFinite(v)) { out.textContent = 'أدخل رقمًا صحيحًا أولًا.'; return; }
    if (!from || !to || from[0] !== to[0]) { out.textContent = 'اختر وحدتين من نفس النوع (طول/كتلة/حجم).'; return; }
    var r = v * from[1] / to[1];
    out.textContent = String(Math.round(r * 1e10) / 1e10) + ' ' + $('convTo').selectedOptions[0].textContent;
  }

  // الملاحظات
  var NOTES_KEY = 'aios-tools-notes-v1';
  function loadNotes() { try { return JSON.parse(localStorage.getItem(NOTES_KEY) || '[]'); } catch (e) { return []; } }
  function saveNotes(a) { try { localStorage.setItem(NOTES_KEY, JSON.stringify(a)); } catch (e) { /* quota */ } }
  function renderNotes() {
    var list = $('notesList'); if (!list) return;
    var notes = loadNotes();
    var empty = $('notesEmpty');
    if (empty) empty.hidden = notes.length > 0;
    list.innerHTML = '';
    notes.forEach(function (n) {
      var box = document.createElement('article');
      box.className = 'note';
      var p = document.createElement('p');
      p.textContent = n.text;
      var meta = document.createElement('small');
      meta.textContent = n.at;
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'del'; del.textContent = 'حذف';
      del.addEventListener('click', function () {
        saveNotes(loadNotes().filter(function (x) { return x.id !== n.id; }));
        renderNotes();
      });
      box.appendChild(p); box.appendChild(meta); box.appendChild(del);
      list.appendChild(box);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('navCalc').addEventListener('click', function () { show('Calc'); });
    $('navConv').addEventListener('click', function () { show('Conv'); });
    $('navNotes').addEventListener('click', function () { show('Notes'); });
    document.querySelectorAll('[data-k]').forEach(function (b) {
      b.addEventListener('click', function () { calcKey(b.getAttribute('data-k')); });
    });
    ['convValue', 'convFrom', 'convTo'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', convert);
    });
    var form = $('noteForm');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ta = $('noteText');
      var text = (ta.value || '').trim();
      if (!text) { ta.focus(); return; }
      var notes = loadNotes();
      notes.unshift({ id: Date.now(), text: text, at: new Date().toLocaleString('ar-EG-u-nu-latn') });
      saveNotes(notes);
      ta.value = '';
      renderNotes();
    });
    renderCalc();
    convert();
    renderNotes();
  });
})();
`
  return [
    { name: 'index.html', content: index },
    { name: 'style.css', content: css },
    { name: 'app.js', content: app },
  ]
}

/**
 * قالب تطبيق إسلامي كامل منفصل الملفات — أذكار بعدّادات، مسبحة بأهداف،
 * متابعة صلوات يومية، سور قصيرة للتلاوة، وآية اليوم. بلا alert وبلا
 * بيانات وهمية: مواقيت الصلاة الفلكية لا تُختلق (تُتابَع الصلوات كقائمة
 * إنجاز محفوظة محليًا)، والنصوص القرآنية لسور كاملة مشهورة محفوظة بدقة.
 */
const ISLAMIC_INDEX = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>تطبيقي الإسلامي</title>
<meta name="description" content="أذكار ومسبحة ومتابعة صلوات وقرآن — تطبيق إسلامي شخصي يعمل على جهازك">
<meta property="og:title" content="تطبيقي الإسلامي">
<meta property="og:description" content="أذكار وتسبيح ومتابعة صلوات وسور قصيرة للتلاوة">
<meta name="theme-color" content="#06231B">
<link rel="stylesheet" href="style.css">
</head>
<body>
<header class="site">
<h1>🕌 تطبيقي الإسلامي</h1>
<p class="dates"><span id="hijriDate">…</span> · <span id="gregDate"></span></p>
</header>
<nav class="tabs" aria-label="أقسام التطبيق">
<button type="button" class="nav-btn active" data-tab="home">الرئيسية</button>
<button type="button" class="nav-btn" data-tab="prayers">الصلوات</button>
<button type="button" class="nav-btn" data-tab="azkar">الأذكار</button>
<button type="button" class="nav-btn" data-tab="tasbih">المسبحة</button>
<button type="button" class="nav-btn" data-tab="quran">القرآن</button>
</nav>
<main>
<section id="page-home" class="page active">
<div class="card verse-card">
<h2>آية للتدبر</h2>
<p id="verseText" class="verse-text"></p>
<p id="verseSource" class="muted"></p>
<button type="button" id="verseNext" class="btn-primary">آية أخرى</button>
</div>
<div class="card">
<h2>يومك اليوم</h2>
<p>الصلوات المنجزة: <b id="homePrayersText">0 من 5</b></p>
<p>أذكار مكتملة: <b id="homeAdhkarText">0</b></p>
<div class="row">
<button type="button" class="nav-btn btn-ghost" data-tab="prayers">متابعة الصلوات</button>
<button type="button" class="nav-btn btn-ghost" data-tab="tasbih">فتح المسبحة</button>
<button type="button" class="nav-btn btn-ghost" data-tab="quran">تلاوة قصيرة</button>
</div>
</div>
</section>
<section id="page-prayers" class="page">
<div class="card">
<h2>متابعة الصلوات اليومية</h2>
<p class="muted">علّم على كل صلاة تؤديها — يُحفظ تقدمك على جهازك ويتجدد كل يوم.</p>
<div id="prayerList"></div>
<p id="prayerProgress"></p>
<div class="bar"><div id="prayerBarFill" class="bar-fill"></div></div>
</div>
</section>
<section id="page-azkar" class="page">
<div class="card">
<h2>الأذكار</h2>
<div class="row" role="group" aria-label="تصنيفات الأذكار">
<button type="button" class="cat-btn active" data-cat="الكل">الكل</button>
<button type="button" class="cat-btn" data-cat="الصباح">الصباح</button>
<button type="button" class="cat-btn" data-cat="المساء">المساء</button>
<button type="button" class="cat-btn" data-cat="بعد الصلاة">بعد الصلاة</button>
</div>
<div id="dhikrList"></div>
<p id="dhikrProgress"></p>
<div class="bar"><div id="dhikrBarFill" class="bar-fill"></div></div>
<button type="button" id="dhikrReset" class="btn-ghost">إعادة تعيين الأذكار</button>
</div>
</section>
<section id="page-tasbih" class="page">
<div class="card tasbih-card">
<h2>المسبحة الإلكترونية</h2>
<p id="tasbihPhrase" class="tasbih-phrase"></p>
<p id="tasbihCount" class="tasbih-big">0</p>
<p class="muted">الهدف: <span id="tasbihTargetLabel">33</span> · الدورات المكتملة: <span id="tasbihCycles">0</span></p>
<p id="tasbihTotalText" class="muted"></p>
<div class="row" role="group" aria-label="هدف التسبيح">
<button type="button" class="target-btn active" data-target="33">33</button>
<button type="button" class="target-btn" data-target="99">99</button>
<button type="button" class="target-btn" data-target="100">100</button>
</div>
<button type="button" id="tasbihBtn" class="tasbih-main">سبّح</button>
<button type="button" id="tasbihReset" class="btn-ghost">تصفير العداد</button>
</div>
</section>
<section id="page-quran" class="page">
<div class="card">
<h2>سور قصيرة للتلاوة</h2>
<div id="surahList" class="row wrap"></div>
<div id="surahView" hidden>
<h3 id="surahTitle"></h3>
<p id="surahMeta" class="muted"></p>
<p id="surahText" class="quran-text"></p>
<div class="row">
<button type="button" id="fontDec" class="btn-ghost">تصغير الخط</button>
<button type="button" id="fontInc" class="btn-ghost">تكبير الخط</button>
<button type="button" id="surahBack" class="btn-primary">عودة للقائمة</button>
</div>
</div>
</div>
</section>
</main>
<footer class="site-foot">بياناتك محفوظة محليًا على هذا الجهاز فقط — لا خادم ولا إرسال خارجي.</footer>
<script src="data.js" defer></script>
<script src="app.js" defer></script>
</body>
</html>
`

const ISLAMIC_CSS = `:root{--bg:#06231B;--bg2:#0B2E23;--surface:#0E3A2C;--gold:#C9A227;--gold2:#E7C65A;--text:#F2EFE4;--muted:#A8C3B2;--radius:14px;--radius-lg:22px}
*{box-sizing:border-box}
body{margin:0;font-family:Tahoma,Arial,sans-serif;color:var(--text);background-color:var(--bg);background-image:repeating-linear-gradient(45deg,rgba(201,162,39,.05) 0 2px,transparent 2px 20px),linear-gradient(var(--bg2),var(--bg))}
header.site{background:var(--bg2);border-bottom:2px solid var(--gold);padding:22px 16px 14px;text-align:center}
header.site h1{margin:0 0 6px;font-size:26px;color:var(--gold2)}
.dates{margin:0;color:var(--muted);font-size:14px}
nav.tabs{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;padding:12px;background:rgba(0,0,0,.3);position:sticky;top:0;z-index:5}
button{min-height:44px;border-radius:12px;border:1px solid rgba(201,162,39,.45);background:transparent;color:var(--text);font-family:inherit;font-size:15px;font-weight:700;padding:10px 18px;cursor:pointer}
button:hover{border-color:var(--gold)}
button:focus-visible{outline:2px solid var(--gold2);outline-offset:2px}
.nav-btn.active,.cat-btn.active,.target-btn.active{background:var(--gold);color:#231A02;border-color:var(--gold)}
main{max-width:860px;margin:0 auto;padding:18px}
.page{display:none}.page.active{display:block}
.card{background:var(--surface);border:1px solid rgba(201,162,39,.35);border-radius:var(--radius-lg);padding:20px;margin:14px 0}
h2{margin-top:0;color:var(--gold2)}
.muted{color:var(--muted)}
.verse-text{font-size:24px;line-height:2;text-align:center}
.verse-card{text-align:center}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.btn-primary{background:var(--gold);color:#231A02}
.btn-ghost{background:transparent}
.bar{height:12px;background:rgba(255,255,255,.12);border-radius:999px;overflow:hidden;margin:10px 0}
.bar-fill{height:100%;background:var(--gold);width:0%}
.prayer-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px solid rgba(255,255,255,.09)}
.prayer-toggle.done{background:#12805C;color:#fff;border-color:#12805C}
.dhikr-card{border:1px solid rgba(201,162,39,.3);border-radius:var(--radius);padding:14px;margin:10px 0}
.dhikr-card.done{opacity:.5}
.dhikr-count{font-size:26px;font-weight:800;color:var(--gold2)}
.dhikr-cat{display:inline-block;background:rgba(201,162,39,.18);color:var(--gold2);border-radius:999px;padding:2px 10px;font-size:12px;margin-bottom:6px}
.tasbih-card{text-align:center}
.tasbih-phrase{font-size:28px;color:var(--gold2);margin:6px 0}
.tasbih-big{font-size:64px;font-weight:800;margin:6px 0;line-height:1.1}
.tasbih-main{display:block;width:100%;max-width:320px;margin:14px auto;min-height:72px;font-size:22px;background:var(--gold);color:#231A02;border-radius:999px}
.surah-btn{flex:1 1 140px}
.quran-text{font-size:28px;line-height:2.15;text-align:justify}
footer.site-foot{text-align:center;color:var(--muted);padding:18px;font-size:13px}
`

const ISLAMIC_DATA_JS = `window.ISLAMIC_DATA = {
  prayers: ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'],
  tasbihPhrases: ['سبحان الله', 'الحمد لله', 'الله أكبر'],
  verses: [
    { text: 'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ', source: 'سورة الرعد — 28' },
    { text: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا', source: 'سورة الشرح — 5' },
    { text: 'إِنَّ اللَّهَ وَمَلَائِكَتَهُ يُصَلُّونَ عَلَى النَّبِيِّ', source: 'سورة الأحزاب — 56' },
    { text: 'إِنَّ اللَّهَ مَعَ الصَّابِرِينَ', source: 'سورة البقرة — 153' },
    { text: 'وَقُل رَّبِّ زِدْنِي عِلْمًا', source: 'سورة طه — 114' }
  ],
  adhkar: [
    { cat: 'الصباح', text: 'سبحان الله وبحمده', count: 100 },
    { cat: 'الصباح', text: 'أستغفر الله', count: 100 },
    { cat: 'الصباح', text: 'اللهم صلِّ على محمد', count: 100 },
    { cat: 'المساء', text: 'سبحان الله وبحمده', count: 100 },
    { cat: 'المساء', text: 'أستغفر الله', count: 100 },
    { cat: 'المساء', text: 'اللهم صلِّ على محمد', count: 100 },
    { cat: 'بعد الصلاة', text: 'سبحان الله', count: 33 },
    { cat: 'بعد الصلاة', text: 'الحمد لله', count: 33 },
    { cat: 'بعد الصلاة', text: 'الله أكبر', count: 33 },
    { cat: 'بعد الصلاة', text: 'لا إله إلا الله وحده لا شريك له', count: 33 }
  ],
  surahs: [
    { name: 'الفاتحة', ayahs: 7, type: 'مكية', text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۝ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ ۝ الرَّحْمَٰنِ الرَّحِيمِ ۝ مَالِكِ يَوْمِ الدِّينِ ۝ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ۝ اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ ۝ صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ' },
    { name: 'الإخلاص', ayahs: 4, type: 'مكية', text: 'قُلْ هُوَ اللَّهُ أَحَدٌ ۝ اللَّهُ الصَّمَدُ ۝ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝ وَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ' },
    { name: 'الفلق', ayahs: 5, type: 'مكية', text: 'قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۝ مِن شَرِّ مَا خَلَقَ ۝ وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ ۝ وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۝ وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ' },
    { name: 'الناس', ayahs: 6, type: 'مكية', text: 'قُلْ أَعُوذُ بِرَبِّ النَّاسِ ۝ مَلِكِ النَّاسِ ۝ إِلَٰهِ النَّاسِ ۝ مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۝ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۝ مِنَ الْجِنَّةِ وَالنَّاسِ' },
    { name: 'الكوثر', ayahs: 3, type: 'مكية', text: 'إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ ۝ فَصَلِّ لِرَبِّكَ وَانْحَرْ ۝ إِنَّ شَانِئَكَ هُوَ الْأَبْتَرُ' }
  ]
};
`

const ISLAMIC_APP_JS = `(function () {
  'use strict';
  var DATA = window.ISLAMIC_DATA || { prayers: [], tasbihPhrases: ['سبحان الله'], verses: [], adhkar: [], surahs: [] };
  var KEY = 'islamic_app_v1';
  function todayKey() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function defaults() {
    return { date: todayKey(), prayers: {}, adhkar: {}, verseIdx: 0, quranFont: 28, tasbih: { phraseIdx: 0, count: 0, cycles: 0, total: 0, target: 33 } };
  }
  var state = defaults();
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) { var parsed = JSON.parse(raw); if (parsed && typeof parsed === 'object') state = Object.assign(defaults(), parsed); }
  } catch (e) {}
  if (!state.tasbih) state.tasbih = defaults().tasbih;
  state.tasbih = Object.assign(defaults().tasbih, state.tasbih || {});
  if (state.date !== todayKey()) { state.date = todayKey(); state.prayers = {}; state.adhkar = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function $(id) { return document.getElementById(id); }
  var currentCat = 'الكل';

  function renderDates() {
    try { $('hijriDate').textContent = new Intl.DateTimeFormat('ar-SA-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); }
    catch (e) { $('hijriDate').textContent = 'التاريخ الهجري'; }
    try { $('gregDate').textContent = new Intl.DateTimeFormat('ar', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); } catch (e) {}
  }

  function renderVerse() {
    var list = DATA.verses || [];
    if (!list.length) { $('verseText').textContent = ''; $('verseSource').textContent = ''; return; }
    var idx = ((state.verseIdx % list.length) + list.length) % list.length;
    $('verseText').textContent = list[idx].text;
    $('verseSource').textContent = list[idx].source || '';
  }

  function donenessSummary() {
    var done = 0;
    (DATA.prayers || []).forEach(function (p) { if (state.prayers[p]) done += 1; });
    var dhikrDone = 0;
    (DATA.adhkar || []).forEach(function (d, i) { if (state.adhkar[i] !== undefined && state.adhkar[i] <= 0) dhikrDone += 1; });
    return { prayersDone: done, dhikrDone: dhikrDone };
  }

  function renderPrayers() {
    var wrap = $('prayerList');
    wrap.innerHTML = '';
    (DATA.prayers || []).forEach(function (name) {
      var row = document.createElement('div');
      row.className = 'prayer-row';
      var label = document.createElement('span');
      label.textContent = name;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'prayer-toggle' + (state.prayers[name] ? ' done' : '');
      btn.textContent = state.prayers[name] ? 'تمت ✓' : 'تعيين كمنجز';
      btn.setAttribute('aria-label', 'تعيين ' + name + ' كمنجز');
      btn.addEventListener('click', function () {
        state.prayers[name] = !state.prayers[name];
        save(); renderPrayers(); renderHomeStats();
      });
      row.appendChild(label);
      row.appendChild(btn);
      wrap.appendChild(row);
    });
    var done = donenessSummary().prayersDone;
    var total = (DATA.prayers || []).length || 1;
    $('prayerProgress').textContent = 'أنجزت ' + done + ' من ' + total + ' صلوات اليوم';
    $('prayerBarFill').style.width = Math.round((done / total) * 100) + '%';
  }

  function remainingOf(i) {
    var target = DATA.adhkar[i].count || 0;
    var left = state.adhkar[i];
    return left === undefined ? target : left;
  }

  function renderAdhkar() {
    var wrap = $('dhikrList');
    wrap.innerHTML = '';
    var doneCount = 0;
    var shown = 0;
    (DATA.adhkar || []).forEach(function (d, i) {
      if (currentCat !== 'الكل' && d.cat !== currentCat) return;
      shown += 1;
      var left = remainingOf(i);
      if (left <= 0) doneCount += 1;
      var card = document.createElement('div');
      card.className = 'dhikr-card' + (left <= 0 ? ' done' : '');
      var chip = document.createElement('span');
      chip.className = 'dhikr-cat';
      chip.textContent = d.cat;
      var txt = document.createElement('p');
      txt.textContent = d.text;
      var cnt = document.createElement('p');
      cnt.className = 'dhikr-count';
      cnt.textContent = left > 0 ? left : 'تم ✓';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dhikr-inc btn-primary';
      btn.textContent = left > 0 ? 'سبّح' : 'مكتمل ✓';
      btn.disabled = left <= 0;
      btn.addEventListener('click', function () {
        state.adhkar[i] = Math.max(0, remainingOf(i) - 1);
        save(); renderAdhkar(); renderHomeStats();
      });
      card.appendChild(chip);
      card.appendChild(txt);
      card.appendChild(cnt);
      card.appendChild(btn);
      wrap.appendChild(card);
    });
    $('dhikrProgress').textContent = 'مكتمل: ' + doneCount + ' من ' + shown + ' أذكار في هذا التصنيف';
    var pct = shown ? Math.round((doneCount / shown) * 100) : 0;
    $('dhikrBarFill').style.width = pct + '%';
  }

  function renderTasbih() {
    var phrases = DATA.tasbihPhrases && DATA.tasbihPhrases.length ? DATA.tasbihPhrases : ['سبحان الله'];
    var t = state.tasbih;
    $('tasbihPhrase').textContent = phrases[t.phraseIdx % phrases.length];
    $('tasbihCount').textContent = t.count;
    $('tasbihTargetLabel').textContent = t.target;
    $('tasbihCycles').textContent = t.cycles;
    $('tasbihTotalText').textContent = 'المجموع الكلي منذ البدء: ' + t.total;
    document.querySelectorAll('.target-btn').forEach(function (b) {
      b.classList.toggle('active', Number(b.getAttribute('data-target')) === t.target);
    });
  }

  function renderHomeStats() {
    var s = donenessSummary();
    $('homePrayersText').textContent = s.prayersDone + ' من ' + (DATA.prayers || []).length;
    $('homeAdhkarText').textContent = s.dhikrDone + ' ذكر';
  }

  function renderSurahList() {
    var wrap = $('surahList');
    wrap.innerHTML = '';
    (DATA.surahs || []).forEach(function (s, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'surah-btn';
      btn.textContent = 'سورة ' + s.name;
      btn.addEventListener('click', function () { openSurah(i); });
      wrap.appendChild(btn);
    });
  }

  function openSurah(i) {
    var s = (DATA.surahs || [])[i];
    if (!s) return;
    $('surahList').style.display = 'none';
    $('surahView').hidden = false;
    $('surahTitle').textContent = 'سورة ' + s.name;
    $('surahMeta').textContent = s.type + ' • ' + s.ayahs + ' آيات';
    var textEl = $('surahText');
    textEl.textContent = s.text;
    textEl.style.fontSize = (state.quranFont || 28) + 'px';
  }

  function showPage(tab) {
    document.querySelectorAll('.page').forEach(function (sec) {
      sec.classList.toggle('active', sec.id === 'page-' + tab);
    });
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      if (b.getAttribute('data-tab') === tab) b.classList.add('active'); else b.classList.remove('active');
    });
  }

  function renderAll() {
    renderDates();
    renderVerse();
    renderPrayers();
    renderAdhkar();
    renderTasbih();
    renderSurahList();
    renderHomeStats();
  }

  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () { showPage(b.getAttribute('data-tab')); });
  });
  document.querySelectorAll('.cat-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      currentCat = b.getAttribute('data-cat');
      document.querySelectorAll('.cat-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      renderAdhkar();
    });
  });
  document.querySelectorAll('.target-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      state.tasbih.target = Number(b.getAttribute('data-target')) || 33;
      state.tasbih.count = 0;
      save(); renderTasbih();
    });
  });
  $('tasbihBtn').addEventListener('click', function () {
    var phrases = DATA.tasbihPhrases && DATA.tasbihPhrases.length ? DATA.tasbihPhrases : ['سبحان الله'];
    var t = state.tasbih;
    t.count += 1;
    t.total += 1;
    if (t.count >= t.target) {
      t.cycles += 1;
      t.count = 0;
      t.phraseIdx = (t.phraseIdx + 1) % phrases.length;
    }
    save(); renderTasbih();
  });
  $('tasbihReset').addEventListener('click', function () {
    state.tasbih.count = 0;
    save(); renderTasbih();
  });
  $('dhikrReset').addEventListener('click', function () {
    state.adhkar = {};
    save(); renderAdhkar(); renderHomeStats();
  });
  $('verseNext').addEventListener('click', function () {
    var len = (DATA.verses || []).length || 1;
    state.verseIdx = (state.verseIdx + 1) % len;
    save(); renderVerse();
  });
  $('surahBack').addEventListener('click', function () {
    $('surahView').hidden = true;
    $('surahList').style.display = '';
  });
  $('fontInc').addEventListener('click', function () {
    state.quranFont = Math.min(44, (state.quranFont || 28) + 4);
    save();
    $('surahText').style.fontSize = state.quranFont + 'px';
  });
  $('fontDec').addEventListener('click', function () {
    state.quranFont = Math.max(20, (state.quranFont || 28) - 4);
    save();
    $('surahText').style.fontSize = state.quranFont + 'px';
  });

  renderAll();
})();
`

export function buildIslamicTemplate() {
  return [
    { name: 'index.html', content: ISLAMIC_INDEX },
    { name: 'style.css', content: ISLAMIC_CSS },
    { name: 'data.js', content: ISLAMIC_DATA_JS },
    { name: 'app.js', content: ISLAMIC_APP_JS },
  ]
}

export const BUILDER_TEMPLATES = [
  {
    id: 'store',
    label: 'متجر إلكتروني عامل',
    desc: 'منتجات وسلة وحفظ محلي — كل زر يعمل فعليًا',
    icon: 'LayoutTemplate',
    files: () => ensureSeoPwaFiles(buildStoreTemplate(), { name: 'متجري' }),
  },
  {
    id: 'tools',
    label: 'أدوات يومية عاملة',
    desc: 'حاسبة ومحول وحدات وملاحظات محلية',
    icon: 'Wrench',
    files: () => ensureSeoPwaFiles(buildToolsTemplate(), { name: 'أدواتي اليومية' }),
  },
  {
    id: 'islamic',
    label: 'تطبيق إسلامي',
    desc: 'أذكار ومسبحة ومتابعة صلوات وقرآن — محفوظة محليًا بلا بيانات وهمية',
    icon: 'Moon',
    files: () => ensureSeoPwaFiles(buildIslamicTemplate(), { name: 'تطبيقي الإسلامي' }),
  },
  {
    id: 'snake', label: 'لعبة الثعبان', desc: 'كانفس كاملة بلوحة مفاتيح وأزرار لمس', icon: 'Puzzle',
    files: () => [{ name: 'index.html', content: SNAKE_APP }],
  },
  {
    id: 'notes', label: 'دفتر ملاحظات', desc: 'إضافة وحذف وبحث محفوظة محليًا', icon: 'FileText',
    files: () => [{ name: 'index.html', content: NOTES_APP }],
  },
  {
    id: 'finance', label: 'لوحة مالية', desc: 'دخل ومصاريف ورسم أعمدة للفئات', icon: 'BarChart3',
    files: () => [{ name: 'index.html', content: FINANCE_APP }],
  },
]

const STORE_APP = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>متجري</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#f8f9fa;color:#E2E8F0}
header{position:sticky;top:0;background:#ffffff;border-bottom:1px solid rgba(255,255,255,.08);padding:14px 18px;display:flex;justify-content:space-between;align-items:center;z-index:2}
h1{margin:0;font-size:20px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px;padding:18px}
.card{background:#ffffff;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:14px}
.emoji{font-size:38px}.price{color:#34D399;font-weight:800}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:9px 14px;font-weight:700;cursor:pointer;width:100%}
#cartBar{position:fixed;bottom:0;inset-inline:0;background:#ffffff;border-top:1px solid rgba(255,255,255,.1);padding:12px 18px;display:flex;justify-content:space-between;align-items:center}
#cartBar button{width:auto}
</style></head><body>
<header><h1>🛍 متجري</h1><span>السلة: <b id="count">0</b> · المجموع: <b id="total" style="color:#34D399">0 ₪</b></span></header>
<main class="grid" id="grid"></main>
<div id="cartBar"><span id="cartText">سلتك فارغة</span><button id="checkout">إتمام الطلب</button></div>
<script>
var PRODUCTS=[
 {name:'سماعات لاسلكية',price:149,emoji:'🎧'},{name:'ساعة ذكية',price:299,emoji:'⌚'},
 {name:'حذاء رياضي',price:210,emoji:'👟'},{name:'حقيبة ظهر',price:120,emoji:'🎒'},
 {name:'لوحة مفاتيح',price:180,emoji:'⌨️'},{name:'مصباح مكتب',price:75,emoji:'💡'},
 {name:'زجاجة ماء',price:35,emoji:'💧'},{name:'دفتر ملاحظات',price:25,emoji:'📓'}];
var cart={};
function money(n){return n+' ₪'}
function render(){
 var g=document.getElementById('grid'); g.innerHTML='';
 PRODUCTS.forEach(function(p,i){
  var d=document.createElement('div'); d.className='card';
  d.innerHTML='<div class="emoji">'+p.emoji+'</div><h3>'+p.name+'</h3><p class="price">'+money(p.price)+'</p>';
  var b=document.createElement('button'); b.textContent=cart[i]?('في السلة ('+cart[i]+') — أضف أخرى'):'أضف إلى السلة';
  b.onclick=function(){cart[i]=(cart[i]||0)+1; render()};
  d.appendChild(b); g.appendChild(d);
 });
 var c=0,t=0; Object.keys(cart).forEach(function(k){c+=cart[k]; t+=cart[k]*PRODUCTS[k].price});
 document.getElementById('count').textContent=c;
 document.getElementById('total').textContent=money(t);
 document.getElementById('cartText').textContent=c?('لديك '+c+' منتج — المجموع '+money(t)):'سلتك فارغة';
}
document.getElementById('checkout').onclick=function(){
 var c=Object.keys(cart).length;
 if(!c){alert('أضف منتجات أولًا');return}
 alert('تم إرسال طلبك بنجاح! شكرًا لتسوقك معنا');
 cart={}; render();
};
render();
</script></body></html>`

const SNAKE_APP = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>لعبة الثعبان</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#f8f9fa;color:#E2E8F0;text-align:center}
h1{margin:14px 0 4px}p{color:#94A3B8;margin:4px}
canvas{background:#ffffff;border:2px solid #10B981;border-radius:12px;max-width:92vw}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer;margin:3px;font-size:17px}
</style></head><body>
<h1>🐍 الثعبان</h1><p>النقاط: <b id="score">0</b> · الأفضل: <b id="best">0</b></p>
<canvas id="c" width="400" height="400"></canvas>
<p id="msg">استخدم الأسهم أو الأزرار للتحكم</p>
<button id="restart">↻ إعادة البدء</button>
<div>
<button data-d="up">⬆</button><br>
<button data-d="left">⬅</button><button data-d="down">⬇</button><button data-d="right">➡</button>
</div>
<script>
var cv=document.getElementById('c'),x=cv.getContext('2d'),N=20,cell=20;
var snake,dir,food,score,timer;
var best=Number(localStorage.getItem('snake-best')||0);
document.getElementById('best').textContent=best;
function placeFood(){food={x:Math.floor(Math.random()*N),y:Math.floor(Math.random()*N)}}
function reset(){snake=[{x:10,y:10},{x:9,y:10},{x:8,y:10}];dir={x:1,y:0};score=0;placeFood();document.getElementById('score').textContent=0;document.getElementById('msg').textContent='انطلق!';clearInterval(timer);timer=setInterval(step,110)}
function step(){
 var h={x:snake[0].x+dir.x,y:snake[0].y+dir.y};
 if(h.x<0||h.y<0||h.x>=N||h.y>=N||snake.some(function(s){return s.x===h.x&&s.y===h.y})){
  clearInterval(timer);
  if(score>best){best=score;localStorage.setItem('snake-best',best);document.getElementById('best').textContent=best}
  document.getElementById('msg').textContent='انتهت اللعبة! نقاطك '+score+' — اضغط إعادة البدء';
  return;
 }
 snake.unshift(h);
 if(h.x===food.x&&h.y===food.y){score++;document.getElementById('score').textContent=score;placeFood()}else snake.pop();
 x.fillStyle='#ffffff';x.fillRect(0,0,400,400);
 x.fillStyle='#F87171';x.beginPath();x.arc(food.x*cell+10,food.y*cell+10,8,0,7);x.fill();
 snake.forEach(function(s,i){x.fillStyle=i?'#34D399':'#10B981';x.fillRect(s.x*cell+1,s.y*cell+1,cell-2,cell-2)});
}
function setDir(d){var m={up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}};var n=m[d];if(n.x===-dir.x&&n.y===-dir.y)return;dir=n}
document.addEventListener('keydown',function(e){var k=e.key;if(k==='ArrowUp')setDir('up');else if(k==='ArrowDown')setDir('down');else if(k==='ArrowLeft')setDir('left');else if(k==='ArrowRight')setDir('right');else return;e.preventDefault()});
document.querySelectorAll('[data-d]').forEach(function(b){b.onclick=function(){setDir(b.dataset.d)}});
document.getElementById('restart').onclick=reset;
reset();
</script></body></html>`

const NOTES_APP = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ملاحظاتي</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#f8f9fa;color:#E2E8F0}
.wrap{max-width:720px;margin:0 auto;padding:18px}
h1{margin:4px 0 14px}
textarea,input{width:100%;background:#ffffff;color:#E2E8F0;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:11px 12px;margin-bottom:9px}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer}
.note{background:#ffffff;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:13px 15px;margin-top:10px;white-space:pre-wrap}
.note small{color:#64748B;display:block;margin-top:7px}
.del{background:transparent;color:#F87171;border:1px solid rgba(248,113,113,.4);padding:5px 10px;font-size:12px}
.row{display:flex;justify-content:space-between;align-items:center}
</style></head><body><div class="wrap">
<h1>📝 ملاحظاتي</h1>
<textarea id="txt" rows="3" placeholder="اكتب ملاحظتك هنا..."></textarea>
<button id="add">+ إضافة الملاحظة</button>
<input id="q" placeholder="ابحث في ملاحظاتك..." style="margin-top:14px">
<div id="list"></div>
</div><script>
var KEY='my-notes-v1';
function load(){try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch(e){return[]}}
function save(n){localStorage.setItem(KEY,JSON.stringify(n))}
function render(){
 var q=document.getElementById('q').value.trim();
 var list=document.getElementById('list'); list.innerHTML='';
 load().filter(function(n){return !q||n.text.indexOf(q)>-1}).forEach(function(n,i){
  var d=document.createElement('div'); d.className='note';
  var head=document.createElement('div'); head.className='row';
  var t=document.createElement('span'); t.textContent='ملاحظة';
  var b=document.createElement('button'); b.className='del'; b.textContent='حذف';
  b.onclick=function(){var a=load();a=a.filter(function(x){return x.id!==n.id});save(a);render()};
  head.appendChild(t); head.appendChild(b);
  var body=document.createElement('div'); body.textContent=n.text;
  var meta=document.createElement('small'); meta.textContent=n.at;
  d.appendChild(head); d.appendChild(body); d.appendChild(meta);
  list.appendChild(d);
 });
 if(!list.children.length) list.innerHTML='<p style="color:#64748B">لا ملاحظات بعد — أضف أول ملاحظة.</p>';
}
document.getElementById('add').onclick=function(){
 var t=document.getElementById('txt').value.trim(); if(!t)return;
 var a=load(); a.unshift({id:Date.now(),text:t,at:new Date().toLocaleString('ar')}); save(a);
 document.getElementById('txt').value=''; render();
};
document.getElementById('q').oninput=render;
render();
</script></body></html>`

const FINANCE_APP = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>لوحتي المالية</title><style>
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#f8f9fa;color:#E2E8F0}
.wrap{max-width:760px;margin:0 auto;padding:18px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:14px 0}
.stat{background:#ffffff;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:16px;text-align:center}
.stat b{font-size:21px;display:block;margin-top:5px}
input,select{width:100%;background:#ffffff;color:#E2E8F0;border:1px solid rgba(255,255,255,.12);border-radius:11px;padding:10px 12px;margin-bottom:8px}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer}
.row{display:flex;gap:8px}.row>*{flex:1}
.item{display:flex;justify-content:space-between;background:#ffffff;border:1px solid rgba(255,255,255,.07);border-radius:12px;padding:9px 13px;margin-top:7px}
canvas{background:#ffffff;border:1px solid rgba(255,255,255,.08);border-radius:16px;width:100%;margin-top:14px}
</style></head><body><div class="wrap">
<h1>💰 لوحتي المالية</h1>
<div class="stats">
 <div class="stat">الدخل<b id="inc" style="color:#34D399">0</b></div>
 <div class="stat">المصاريف<b id="exp" style="color:#F87171">0</b></div>
 <div class="stat">الرصيد<b id="bal">0</b></div>
</div>
<div class="row">
 <input id="label" placeholder="الوصف (مثال: راتب / تسوق)">
 <input id="amount" type="number" min="1" placeholder="المبلغ">
 <select id="kind"><option value="in">دخل</option><option value="out">مصروف</option></select>
 <select id="cat"><option>عام</option><option>طعام</option><option>مواصلات</option><option>تسوق</option><option>فواتير</option></select>
</div>
<button id="add">+ إضافة</button>
<canvas id="chart" width="700" height="220"></canvas>
<div id="list"></div>
</div><script>
var KEY='my-finance-v1';
function load(){try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch(e){return[]}}
function save(a){localStorage.setItem(KEY,JSON.stringify(a))}
function render(){
 var a=load(),inc=0,exp=0,byCat={};
 a.forEach(function(x){if(x.kind==='in')inc+=x.amount;else{exp+=x.amount;byCat[x.cat]=(byCat[x.cat]||0)+x.amount}});
 document.getElementById('inc').textContent=inc+' ₪';
 document.getElementById('exp').textContent=exp+' ₪';
 var bal=document.getElementById('bal'); bal.textContent=(inc-exp)+' ₪'; bal.style.color=inc-exp>=0?'#34D399':'#F87171';
 var list=document.getElementById('list'); list.innerHTML='';
 a.forEach(function(x){
  var d=document.createElement('div'); d.className='item';
  d.innerHTML='<span>'+x.label+' <small style="color:#64748B">('+x.cat+')</small></span><b style="color:'+(x.kind==='in'?'#34D399':'#F87171')+'">'+(x.kind==='in'?'+':'-')+x.amount+' ₪</b>';
  list.appendChild(d);
 });
 var cv=document.getElementById('chart'),c=cv.getContext('2d');
 c.clearRect(0,0,700,220); c.fillStyle='#94A3B8'; c.font='13px Tahoma';
 var cats=Object.keys(byCat); if(!cats.length){c.fillText('أضف مصروفات لعرض الرسم البياني حسب الفئة',20,110);return}
 var max=Math.max.apply(null,cats.map(function(k){return byCat[k]}));
 var bw=Math.min(90,(660/cats.length)-18),x=30;
 cats.forEach(function(k){
  var h=(byCat[k]/max)*130;
  c.fillStyle='#F97316'; c.fillRect(x,180-h,bw,h);
  c.fillStyle='#E2E8F0'; c.fillText(k,x,205);
  c.fillText(byCat[k]+'',x,172-h);
  x+=bw+18;
 });
}
document.getElementById('add').onclick=function(){
 var label=document.getElementById('label').value.trim();
 var amount=Number(document.getElementById('amount').value);
 if(!label||!(amount>0)){alert('أدخل الوصف والمبلغ');return}
 var a=load(); a.unshift({label:label,amount:amount,kind:document.getElementById('kind').value,cat:document.getElementById('cat').value});
 save(a); document.getElementById('label').value=''; document.getElementById('amount').value=''; render();
};
render();
</script></body></html>`
