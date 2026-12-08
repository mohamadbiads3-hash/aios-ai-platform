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

/* ─── تطوير ضخم للمنشئ: خطة احترافية + بوابة جودة موسعة + SEO/PWA ─── */

/** كلمات دالة على صفحات/أقسام متعددة تستحق ملفات منفصلة. */
const MULTI_PAGE_RE = /(متجر|موقع|منصة|لوحة|نظام|إدارة|تجارة|عيادة|مدرسة|كورس|دورة|حجز|طلبات|منتجات|أسعار|تواصل|رئيسية|صفحات|أقسام|أكواد|لوحة تحكم|dashboard|store|shop|platform|admin|booking)/i

/** يخمّن بنية الملفات الاحترافية من وصف الطلب (حتى 6 ملفات). */
export function inferProjectStructure(prompt, { isEdit = false } = {}) {
  const p = String(prompt || '')
  const multi = MULTI_PAGE_RE.test(p)
  const game = /(لعبة|game|ثعبان|snake|سباق|مغامرة)/i.test(p)
  const files = ['index.html']
  files.push('style.css')
  if (multi || p.length > 120) files.push('app.js')
  if (multi) files.push('data.js')
  if (game) files.push('game.js')
  if (/(بيانات|منتجات|أسعار|كتالوج|catalog|pricing)/i.test(p) && !files.includes('data.js')) files.push('data.js')
  if (/(تواصل|اتصال|حجز|نموذج|form|contact|booking)/i.test(p) && !files.includes('app.js')) files.push('app.js')
  const manifest = files.filter((f) => f.endsWith('.js') || f.endsWith('.css'))
  return {
    files: [...new Set(files)].slice(0, 6),
    pages: multi ? ['الرئيسية', 'المنتجات/المحتوى', 'التفاصيل', 'السلة/الحجز', 'تواصل'] : ['صفحة واحدة متكاملة'],
    isEdit,
    multiPage: multi,
    hasGame: game,
    assets: manifest,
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
    '- ابنِ تنقّلًا حقيقيًا بين الأقسام (SPA بأقسام تُبدّل بالحدث أو روابط صفحات منفصلة)، وكل زر/رابط يجب أن يغيّر الشاشة أو ينفّذ إجراءً حقيقيًا.',
    '- أضف <meta> للوصف وOpen Graph وtheme-color، ووسم <title> واضحًا بالعربية.',
    '- أضف manifest.webmanifest وfavicon.svg وservice worker بسيطًا (sw.js) يعمل في المعاينة دون أخطاء.',
    '- البيانات الأولية (منتجات/أسعار/محتوى) ضعها في data.js ككائنات واضحة، واربط الواجهة بها — لا تكتب بيانات مختلقة داخل HTML متناثرة.',
    '- أضف حالات: تحميل، فارغ، خطأ، نجاح لكل قائمة ونموذج.',
    '- أضف بحثًا/تصفية فورية حيث توجد قوائم، وترتيبًا عند الحاجة.',
    '- التخزين المحلي بمفتاح واحد واضح (JSON) مع استعادة عند الفتح.',
    '- اجعل الأزرار ≥44px، والتنقل بلوحة المفاتيح ممكنًا، واحترم prefers-reduced-motion.',
  ]
  return lines.join('\n')
}

/** فحوص جودة موسعة: SEO/PWA/أداء/إتاحة فوق الحارس الأساسي. */
export function extendedQualityGate(files, html) {
  const base = qualityGate(files, html)
  const rows = [...base.rows]
  const push = (id, label, ok, detail) => rows.push({ id, label, ok: Boolean(ok), detail })
  const allText = (files || []).map((f) => String(f.content || '')).join('\n')
  const names = new Set((files || []).map((f) => String(f.name || '').toLowerCase()))
  push('title-meta', 'وسم عنوان ووصف SEO', /<title>[^<]{3,}<\/title>/i.test(allText) && /name=["']description["']/i.test(allText), /<title>/i.test(allText) ? 'العنوان موجود؛ أضف وصف meta.description' : 'أضف <title> و meta description')
  push('og-tags', 'وسوم Open Graph للمشاركة', /property=["']og:title["']/i.test(allText), /og:title/i.test(allText) ? 'موجودة' : 'أضف og:title و og:description')
  push('pwa-manifest', 'جاهزية PWA (manifest + أيقونة)', names.has('manifest.webmanifest') && names.has('favicon.svg'), names.has('manifest.webmanifest') ? 'البيان موجود' : 'أضف manifest.webmanifest و favicon.svg')
  push('viewport', 'منفذ عرض جوال viewport', /name=["']viewport["']/i.test(allText), /viewport/i.test(allText) ? 'موجود' : 'أضف meta viewport')
  push('semantic', 'وسوم دلالية (header/main/nav/footer)', /<(header|main|nav|footer)[\s>]/i.test(allText), /<(header|main|nav)[\s>]/i.test(allText) ? 'موجودة' : 'استخدم header/main/nav دلالية')
  push('alt-text', 'نص بديل للصور (alt)', !/<img(?![^>]*\balt=)[^>]*>/i.test(allText) || !/<img/i.test(allText), /<img/i.test(allText) ? 'تحقق من alt لكل صورة' : 'لا صور — ارسم بـ SVG/CSS')
  push('data-layer', 'طبقة بيانات منفصلة (data.js) عند الحاجة', !/(منتجات|أسعار|catalog|pricing)/i.test(allText) || names.has('data.js'), names.has('data.js') ? 'data.js موجود' : 'انقل البيانات الثابتة إلى data.js')
  push('no-external-secrets', 'لا مفاتيح سرية في الواجهة', !/service_role|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}/.test(allText), 'تحقق: لا مفاتيح في ملفات المشروع')
  push('touch-targets', 'أهداف لمس ≥44px', /44px|min-height:\s*4[4-9]px|min-height:\s*[5-9]\dpx/.test(allText), /44px/.test(allText) ? 'مضبوطة' : 'اضبط min-height للأزرار على 44px على الأقل')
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
    out.push({ name: 'manifest.webmanifest', content: `${JSON.stringify({ name: cleanName, short_name: cleanName.slice(0, 12), start_url: '.', scope: '.', display: 'standalone', background_color: '#070A12', theme_color: '#2563eb', lang: 'ar', dir: 'rtl', icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' }] }, null, 2)}\n` })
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
  { id: 'emerald', label: 'زمردي ليلي', bg: '#070A12', surface: '#0D1220', primary: '#10B981', accent: '#2DD4BF', text: '#E2E8F0', muted: '#94A3B8' },
  { id: 'ocean', label: 'محيطي', bg: '#04101F', surface: '#0A1E33', primary: '#0EA5E9', accent: '#38BDF8', text: '#E0F2FE', muted: '#7DD3FC' },
  { id: 'sunset', label: 'غروب', bg: '#170B12', surface: '#241119', primary: '#F97316', accent: '#FB7185', text: '#FFF1E6', muted: '#FDBA74' },
  { id: 'violet', label: 'بنفسجي', bg: '#0E0818', surface: '#1B1030', primary: '#8B5CF6', accent: '#E879F9', text: '#EDE9FE', muted: '#C4B5FD' },
  { id: 'sand', label: 'رملي دافئ', bg: '#171310', surface: '#241C16', primary: '#D97706', accent: '#F59E0B', text: '#F5EFE6', muted: '#D6C7B2' },
  { id: 'mono', label: 'أحادي حدّي', bg: '#0A0A0A', surface: '#171717', primary: '#FAFAFA', accent: '#A3A3A3', text: '#FAFAFA', muted: '#A3A3A3' },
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

export const BUILDER_TEMPLATES = [
  {
    id: 'store', label: 'متجر إلكتروني', desc: 'منتجات وسلة شراء ومجموع فوري', icon: 'LayoutTemplate',
    files: () => [{ name: 'index.html', content: STORE_APP }],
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
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#070A12;color:#E2E8F0}
header{position:sticky;top:0;background:#0D1220;border-bottom:1px solid rgba(255,255,255,.08);padding:14px 18px;display:flex;justify-content:space-between;align-items:center;z-index:2}
h1{margin:0;font-size:20px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px;padding:18px}
.card{background:#0D1220;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:14px}
.emoji{font-size:38px}.price{color:#34D399;font-weight:800}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:9px 14px;font-weight:700;cursor:pointer;width:100%}
#cartBar{position:fixed;bottom:0;inset-inline:0;background:#0D1220;border-top:1px solid rgba(255,255,255,.1);padding:12px 18px;display:flex;justify-content:space-between;align-items:center}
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
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#070A12;color:#E2E8F0;text-align:center}
h1{margin:14px 0 4px}p{color:#94A3B8;margin:4px}
canvas{background:#0D1220;border:2px solid #10B981;border-radius:12px;max-width:92vw}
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
 x.fillStyle='#0D1220';x.fillRect(0,0,400,400);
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
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#070A12;color:#E2E8F0}
.wrap{max-width:720px;margin:0 auto;padding:18px}
h1{margin:4px 0 14px}
textarea,input{width:100%;background:#0D1220;color:#E2E8F0;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:11px 12px;margin-bottom:9px}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer}
.note{background:#0D1220;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:13px 15px;margin-top:10px;white-space:pre-wrap}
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
*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial;background:#070A12;color:#E2E8F0}
.wrap{max-width:760px;margin:0 auto;padding:18px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:14px 0}
.stat{background:#0D1220;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:16px;text-align:center}
.stat b{font-size:21px;display:block;margin-top:5px}
input,select{width:100%;background:#0D1220;color:#E2E8F0;border:1px solid rgba(255,255,255,.12);border-radius:11px;padding:10px 12px;margin-bottom:8px}
button{background:#10B981;color:#052e22;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer}
.row{display:flex;gap:8px}.row>*{flex:1}
.item{display:flex;justify-content:space-between;background:#0D1220;border:1px solid rgba(255,255,255,.07);border-radius:12px;padding:9px 13px;margin-top:7px}
canvas{background:#0D1220;border:1px solid rgba(255,255,255,.08);border-radius:16px;width:100%;margin-top:14px}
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
