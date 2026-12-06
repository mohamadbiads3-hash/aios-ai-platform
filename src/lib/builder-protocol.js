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
      out.push({ name: safeName, content: stripFence(chunk), complete })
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
      content: `${JSON.stringify({ name: cleanName, short_name: cleanName.slice(0, 12), start_url: '.', scope: '.', display: 'standalone', background_color: '#070A12', theme_color: '#2563eb', icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' }] }, null, 2)}\n`,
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
