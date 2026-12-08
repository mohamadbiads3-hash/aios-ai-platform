/**
 * محرّك التشغيل — يربط الواجهة بخدمات النماذج المحلية على جهاز المستخدم
 * (Ollama / ComfyUI / جسر التحكم بالكمبيوتر) وبمحرّك السحابة المدمج.
 *
 * كل نداء هنا حقيقي: يرمي خطأً واضحاً عند فشل الاتصال، ولا يعيد بيانات وهمية.
 *
 * ملاحظة معمارية: المتصفح يمنع الصفحات العامة من قراءة ردود خدمات محلية
 * إلا إذا سمحت الخدمة بمنشأ الموقع (CORS). لذلك يدعم المحرّك مسارين:
 *   ١) اتصال مباشر بالخدمة المحلية.
 *   ٢) تمرير الطلب عبر جسر التحكم المحلي (الذي نتحكم برؤوسه، ويرسل
 *      Access-Control-Allow-Private-Network المطلوب في Chrome الحديث).
 * المستخدم يختار المسار من الإعدادات، والتشخيص يشرح سبب الفشل بدقة.
 */
import { liveSearch, webResearch } from './weblive'
import { deepWebSearch } from './lib/searchEngine'
// (حُذف عميل Manus نهائيًا — السحابي الآن عبر مزوّدات بمفتاح المستخدم فقط)
import { completeWithProvider, completeWithProviderStream, fetchProviderModels } from './lib/provider-api'
import { readProviderKey } from './lib/provider-key-store'
import { BRIDGE_VERSION, BRIDGE_FILENAME } from './bridgeScript'
import { assessModel, estimateFootprint, loadCachedDeviceProfile, deviceKnown } from './lib/deviceProfile'

export const DEFAULTS = {
  ollama: 'http://localhost:11434',
  comfy: 'http://localhost:8188',
  pc: 'http://localhost:8090',
}

export class LocalError extends Error {
  constructor(message, code = 'LOCAL_ERROR', hint) {
    super(message)
    this.name = 'LocalError'
    this.code = code
    this.hint = hint
  }
}

function normalizeBase(input, fallback) {
  let v = String(input || '').trim()
  if (!v) return fallback
  if (!/^https?:\/\//i.test(v)) v = `http://${v}`
  try {
    const u = new URL(v)
    return `${u.protocol}//${u.host}`
  } catch {
    return fallback
  }
}

let cfg = { ollama: DEFAULTS.ollama, comfy: DEFAULTS.comfy, pc: DEFAULTS.pc, relay: false }
const BRIDGE_TOKEN_KEY = 'aios.bridge-token.session.v1'

/** تحفظ رمز الجسر في الجلسة الحالية فقط، ولا تدخله ضمن إعدادات الحساب أو قاعدة البيانات. */
export function setBridgeToken(value) {
  const token = String(value || '').trim()
  if (token && !/^[\w-]{32,256}$/.test(token)) return false
  try {
    if (token) window.sessionStorage.setItem(BRIDGE_TOKEN_KEY, token)
    else window.sessionStorage.removeItem(BRIDGE_TOKEN_KEY)
    return true
  } catch {
    return false
  }
}

export function hasBridgeToken() {
  try { return !!window.sessionStorage.getItem(BRIDGE_TOKEN_KEY) } catch { return false }
}

function bridgeToken() {
  try { return window.sessionStorage.getItem(BRIDGE_TOKEN_KEY) || '' } catch { return '' }
}

function requestHeaders(base, initial) {
  const headers = new Headers(initial || {})
  try {
    const resolveOrigin = (value) => new URL(value, typeof window !== 'undefined' ? window.location.href : 'http://localhost').origin
    if (resolveOrigin(base) === resolveOrigin(cfg.pc)) {
      const token = bridgeToken()
      if (token) headers.set('X-AIOS-Bridge-Token', token)
    }
  } catch { /* عنوان غير صالح؛ يرفضه send لاحقاً */ }
  return headers
}

/** يضبط عناوين الخدمات ومسار التمرير. يقرأ من إعدادات التطبيق. */
export function configure(patch = {}) {
  cfg = {
    ollama: normalizeBase(patch.ollamaHost, DEFAULTS.ollama),
    comfy: normalizeBase(patch.comfyHost, DEFAULTS.comfy),
    pc: normalizeBase(patch.bridgeHost, DEFAULTS.pc),
    relay: !!patch.relayServices,
  }
  return cfg
}

export function getEndpoints() {
  return {
    ...cfg,
    ollamaEffective: cfg.relay ? `${cfg.pc}/ollama` : cfg.ollama,
    comfyEffective: cfg.relay ? `${cfg.pc}/comfy` : cfg.comfy,
  }
}

/* للتوافق مع استيرادات قائمة */
export const ENDPOINTS = DEFAULTS

export function appOrigin() {
  try { return window.location.origin } catch { return '' }
}

function altBase(base) {
  if (/\/\/localhost(?=[:/]|$)/i.test(base)) return base.replace(/\/\/localhost/i, '//127.0.0.1')
  if (/\/\/127\.0\.0\.1/i.test(base)) return base.replace(/\/\/127\.0\.0\.1/i, '//localhost')
  return ''
}

function timeoutSignal(ms, outer) {
  const ctrl = new AbortController()
  const t = setTimeout(() => { try { ctrl.abort(new Error('timeout')) } catch { /* ignore */ } }, ms)
  if (outer) {
    if (outer.aborted) ctrl.abort()
    else outer.addEventListener('abort', () => ctrl.abort(), { once: true })
  }
  return { signal: ctrl.signal, done: () => clearTimeout(t) }
}

function netError(err, outer, label) {
  if (outer?.aborted) return err
  if (err?.name === 'AbortError') {
    return new LocalError(
      `انتهت مهلة الاتصال بـ${label}`,
      'TIMEOUT',
      'الخدمة لا تستجيب. تأكد من تشغيلها ثم أعد المحاولة.',
    )
  }
  return new LocalError(
    `لا يمكن الوصول إلى ${label} من هذا المتصفح`,
    'UNREACHABLE',
    'شغّل الخدمة محلياً، واسمح بمنشأ الموقع، أو فعّل «تمرير الطلبات عبر الجسر» من مركز الاتصال.',
  )
}

/**
 * آخر مرة نجح فيها تمرير الطلبات عبر جسر التحكم المحلي.
 * المتصفح يمنع قراءة ردود Ollama وComfyUI مباشرة (CORS + الشبكة الخاصة)،
 * والجسر يسمح بذلك، لذلك نتحوّل إليه تلقائياً عند فشل الاتصال المباشر.
 */
let relaySuccessAt = 0

export function relayState() {
  if (!relaySuccessAt) return 'off'
  return Date.now() - relaySuccessAt < 5 * 60 * 1000 ? 'active' : 'stale'
}

export function relayPathFor(base) {
  if (!base) return ''
  if (base.startsWith(cfg.pc)) return ''
  if (base.includes(':8188')) return `${cfg.pc}/comfy`
  if (base.includes(':11434')) return `${cfg.pc}/ollama`
  return ''
}

/**
 * يرسل طلباً إلى خدمة محلية. الترتيب:
 *   ١) تمرير عبر الجسر إن كان قد نجح سابقاً (أسرع وأضمن)
 *   ٢) اتصال مباشر
 *   ٣) العنوان البديل (localhost ⇄ 127.0.0.1)
 *   ٤) تمرير عبر الجسر (إن لم يُجرَّب بعد)
 */
async function send(base, path, opts = {}, ms = 8000, label = 'الخدمة المحلية') {
  const outer = opts.signal
  const attempt = async (b, msLocal) => {
    const { signal, done } = timeoutSignal(msLocal || ms, outer)
    try {
      return await fetch(`${b}${path}`, {
        ...opts,
        headers: requestHeaders(b, opts.headers),
        signal, mode: 'cors', cache: 'no-store', credentials: 'omit',
      })
    } finally {
      done()
    }
  }

  const proxy = relayPathFor(base)
  const candidates = []
  if (proxy && relaySuccessAt) candidates.push({ base: proxy, proxied: true })
  candidates.push({ base, proxied: false })
  const alt = altBase(base)
  if (alt) candidates.push({ base: alt, proxied: false })
  if (proxy && !relaySuccessAt) candidates.push({ base: proxy, proxied: true })

  // سقف زمني كلي حتى لا ينتظر المستخدم أربع مهل متتالية حين تكون كل الخدمات مغلقة
  const budget = Date.now() + Math.min(ms * 1.7, ms + 6000)

  let lastErr = null
  for (const c of candidates) {
    const left = budget - Date.now()
    if (left < 400) break
    try {
      const res = await attempt(c.base, Math.min(ms, left))
      if (c.proxied) relaySuccessAt = Date.now()
      return { res, base: c.base, proxied: !!c.proxied }
    } catch (err) {
      if (outer?.aborted) throw err
      lastErr = err
    }
  }
  throw netError(lastErr, outer, label)
}

/** محاولة قصيرة عبر عنوان محدَّد — تُستخدم للتشخيص فقط. */
async function attemptVia(base, path) {
  const { signal, done } = timeoutSignal(4000)
  try {
    const res = await fetch(`${base}${path}`, { signal, mode: 'cors', cache: 'no-store', credentials: 'omit' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res
  } finally {
    done()
  }
}

/** فحص وصول منخفض المستوى: يميّز «الخدمة مغلقة» من «CORS يمنع القراءة». */
export async function probeReachable(url, ms = 3500) {
  const { signal, done } = timeoutSignal(ms)
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal, credentials: 'omit' })
    return { reachable: true }
  } catch {
    return { reachable: false }
  } finally {
    done()
  }
}

/* ────────────────────────────── Ollama ────────────────────────────── */

function ollamaBase() {
  const ep = getEndpoints()
  return ep.ollamaEffective
}

const ollamaMetaCache = new Map()

export async function ollamaTags(signal) {
  const { res } = await send(ollamaBase(), '/api/tags', { signal }, 4000, 'Ollama')
  if (!res.ok) throw new LocalError(`Ollama ردّ بالرمز ${res.status}`, `HTTP_${res.status}`)
  const data = await res.json()
  const models = (data.models || [])
    .map((m) => ({
      name: m.name,
      size: m.size || 0,
      modified: m.modified_at,
      family: m.details?.family || '',
      params: m.details?.parameter_size || '',
      quant: m.details?.quantization_level || '',
      familyId: m.details?.family || '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  ollamaMetaCache.clear()
  for (const m of models) ollamaMetaCache.set(m.name, m)
  return models
}

/** النماذج المحمّلة في الذاكرة الآن (لتشخيص استهلاك الرام). */
export async function ollamaPs(signal) {
  const { res } = await send(ollamaBase(), '/api/ps', { signal }, 4000, 'Ollama')
  if (!res.ok) return []
  const data = await res.json().catch(() => ({}))
  return (data.models || []).map((m) => ({
    name: m.name,
    size: m.size || 0,
    vram: m.size_vram || 0,
    until: m.expires_at || '',
  }))
}

export async function ollamaVersion(signal) {
  try {
    const { res } = await send(ollamaBase(), '/api/version', { signal }, 3000, 'Ollama')
    if (!res.ok) return ''
    const data = await res.json().catch(() => ({}))
    return data.version || ''
  } catch {
    return ''
  }
}

/**
 * يكيّف خيارات التشغيل مع قدرات الجهاز: يقصّ طول السياق لما يوصي به تقدير الملاءمة
 * (حتى لا يتجاوز كاش KV الذاكرة الآمنة)، ويضبط num_thread عند العمل الجزئي على المعالج،
 * ويقلّل keep_alive للنماذج الثقيلة حتى لا تبقى محمّلة وتضغط الجهاز. بلا بيانات جهاز/نموذج يمرّ كما هو.
 */
function deviceSafeOllamaOptions({ model, numCtx, temperature, numPredict, modelMeta, device }) {
  const requested = Math.max(1024, Number(numCtx) || 8192)
  const options = { temperature, num_ctx: requested, ...(numPredict ? { num_predict: numPredict } : {}) }
  let keepAlive
  let tier = null
  let needsFree = false
  let freeComfy = false
  try {
    const meta = modelMeta || ollamaMetaCache.get(model) || { name: model }
    const dev = device || loadCachedDeviceProfile()
    if (meta && deviceKnown(dev)) {
      const a = assessModel(meta, dev, { numCtx: requested })
      tier = a.tier
      if (a.recommendedCtx && a.recommendedCtx < requested) options.num_ctx = a.recommendedCtx
      if (a.tier === 'ok' || a.tier === 'tight' || a.tier === 'reduced' || a.tier === 'risk') {
        const cores = Number(dev.cores) || 0
        if (cores > 2) options.num_thread = Math.max(2, Math.min(16, Math.round(cores * 0.75)))
        needsFree = true
      }
      if (a.tier === 'reduced' || a.tier === 'tight' || a.tier === 'risk') freeComfy = true
      keepAlive = a.tier === 'ideal' ? '30m' : '5m'
    }
    if (!needsFree) {
      // بلا بيانات جهاز: النموذج الكبير بالحجم وحده يستحق التفريغ التمهيدي أيضًا
      const fp = estimateFootprint(meta, requested)
      if (fp && fp.weightsGB >= 10) { needsFree = true; freeComfy = true }
    }
  } catch { /* أي فشل في التقدير لا يمنع التوليد */ }
  return { options, keepAlive, tier, needsFree, freeComfy }
}

/** بث محادثة من Ollama — يستدعي onToken مع كل قطعة نص. */
export async function ollamaChat({ model, messages, temperature = 0.7, numCtx = 8192, numPredict, signal, onToken, onThinking, modelMeta, device }) {
  const { options, keepAlive, needsFree, freeComfy } = deviceSafeOllamaOptions({ model, numCtx, temperature, numPredict, modelMeta, device })
  // التفريغ التلقائي قبل النموذج الكبير: ذاكرة النماذج الأخرى (Ollama) + نماذج ComfyUI من VRAM عند الحاجة، ثم يبدأ النموذج
  if (needsFree) {
    try {
      onThinking?.(freeComfy ? 'تفريغ ذاكرة النماذج الأخرى ونماذج الصور (RAM/VRAM) قبل تشغيل النموذج الكبير…' : 'تفريغ ذاكرة النماذج الأخرى قبل تشغيل النموذج…')
      await freeLocalModelMemory({ exceptModel: model, freeComfy })
    } catch { /* التفريغ التمهيدي اختياري ولا يمنع التوليد */ }
  }
  const { res } = await send(
    ollamaBase(),
    '/api/chat',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        ...(keepAlive ? { keep_alive: keepAlive } : {}),
        options,
      }),
      signal,
    },
    15 * 60 * 1000,
    'Ollama',
  )
  if (!res.ok || !res.body) {
    let detail = ''
    try { detail = (await res.text()).slice(0, 300) } catch { /* ignore */ }
    throw new LocalError(
      detail || `تعذّر تشغيل النموذج ${model} (${res.status})`,
      'OLLAMA_CHAT_FAILED',
      res.status === 404 ? 'هذا النموذج غير مثبّت — نزّله من مركز النماذج.' : undefined,
    )
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let full = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() || ''
    for (const line of lines) {
      const chunk = line.trim()
      if (!chunk) continue
      let obj
      try { obj = JSON.parse(chunk) } catch { continue }
      if (obj.error) throw new LocalError(obj.error, 'OLLAMA_ERROR')
      const think = obj.message?.thinking
      if (think) onThinking?.(think)
      const piece = obj.message?.content
      if (piece) { full += piece; onToken?.(piece) }
    }
  }
  try {
    const key = 'aios_model_last_used'
    const map = JSON.parse(localStorage.getItem(key) || '{}')
    map[model] = new Date().toISOString()
    localStorage.setItem(key, JSON.stringify(map))
  } catch { /* التتبع اختياري */ }
  return full
}

/**
 * تنزيل نموذج مع تدفّق تقدّم حقيقي (نسبة مئوية + بايتات).
 * يجمع تقدّم كل طبقة على حدة حتى لا يتراجع الشريط عند الانتقال بين الطبقات.
 */
export async function ollamaPull({ name, signal, onProgress }) {
  const { res } = await send(
    ollamaBase(),
    '/api/pull',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, stream: true }),
      signal,
    },
    60 * 60 * 1000,
    'Ollama',
  )
  if (!res.ok || !res.body) {
    let detail = ''
    try { detail = (await res.text()).slice(0, 300) } catch { /* ignore */ }
    throw new LocalError(detail || `فشل طلب التنزيل (${res.status})`, 'PULL_FAILED')
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const layers = {}
  let succeeded = false
  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      const tail = buf.trim()
      if (tail) {
        let obj
        try { obj = JSON.parse(tail) } catch { obj = null }
        if (obj?.error) throw new LocalError(obj.error, 'PULL_FAILED')
        if (obj?.status === 'success') {
          succeeded = true
          const total = Object.values(layers).reduce((sum, layer) => sum + layer.total, 0)
          onProgress?.({ status: 'success', percent: 100, completed: total, total })
        }
      }
      break
    }
    buf += dec.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() || ''
    for (const line of lines) {
      const chunk = line.trim()
      if (!chunk) continue
      let obj
      try { obj = JSON.parse(chunk) } catch { continue }
      if (obj.error) throw new LocalError(obj.error, 'PULL_FAILED')
      const key = obj.digest || 'manifest'
      if (obj.total) {
        layers[key] = { total: obj.total, completed: obj.completed || 0 }
      }
      const totals = Object.values(layers)
      const grandTotal = totals.reduce((s, l) => s + l.total, 0)
      const grandDone = totals.reduce((s, l) => s + Math.min(l.completed, l.total), 0)
      const percent = grandTotal ? Math.min(100, Math.round((grandDone / grandTotal) * 100)) : 0
      onProgress?.({
        status: obj.status || 'downloading',
        percent,
        completed: grandDone,
        total: grandTotal,
        layerPercent: obj.total ? Math.min(100, Math.round(((obj.completed || 0) / obj.total) * 100)) : 0,
      })
      if (obj.status === 'success') {
        succeeded = true
        onProgress?.({ status: 'success', percent: 100, completed: grandTotal, total: grandTotal })
      }
    }
  }
  if (!succeeded) throw new LocalError(`انتهى تدفق تنزيل ${name} دون تأكيد اكتماله من Ollama`, 'PULL_INCOMPLETE', 'أعد المحاولة بعد التأكد من استقرار Ollama والاتصال بالشبكة.')
  return true
}

export async function ollamaDelete(name) {
  const { res } = await send(
    ollamaBase(),
    '/api/delete',
    { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) },
    20000,
    'Ollama',
  )
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.text()).slice(0, 200) } catch { /* ignore */ }
    throw new LocalError(detail || `تعذّر حذف النموذج (${res.status})`, 'DELETE_FAILED')
  }
  return true
}

/** يحرّر نموذجاً من الذاكرة فوراً. */
export async function ollamaUnload(name) {
  const { res } = await send(
    ollamaBase(),
    '/api/generate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: name, keep_alive: 0 }),
    },
    20000,
    'Ollama',
  )
  return res.ok
}

/**
 * تفريغ ذاكرة النماذج المحلية قبل تشغيل نموذج كبير — حتى لا تتراكم الأوزان في الرام/VRAM ويعلّق الجهاز:
 *  ١) يُفرغ كل نماذج Ollama المحمّلة عدا `exceptModel` (يحرر RAM وVRAM فورًا).
 *  ٢) عند freeComfy: يطلب من ComfyUI تفريغ نماذجه المحمّلة من VRAM عبر ‎/free‎.
 * يعيد تقريرًا بما فُرّغ. كل خطوة اختيارية والأخطاء تُبتلع (الخدمة قد تكون مغلقة أصلًا).
 */
export async function freeLocalModelMemory({ exceptModel = null, freeComfy = false } = {}) {
  const freedOllama = []
  try {
    const loaded = await ollamaPs()
    for (const p of loaded) {
      if (exceptModel && p.name === exceptModel) continue
      const ok = await ollamaUnload(p.name).catch(() => false)
      if (ok) freedOllama.push(p.name)
    }
  } catch { /* Ollama مغلق أو لا نماذج محمّلة */ }
  let freedComfy = false
  if (freeComfy) {
    try {
      const ep = getEndpoints()
      const { res } = await send(ep.comfyEffective, '/free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
      }, 10000, 'ComfyUI')
      freedComfy = res.ok
    } catch { /* ComfyUI مغلق أو بلا نماذج محمّلة */ }
  }
  return { freedOllama, freedComfy }
}

/* ────────────────────────────── ComfyUI ───────────────────────────── */

const COMFY_UNET = 'flux1-schnell-fp8.safetensors'

function comfyWorkflow(prompt, seed, width = 1024, height = 1024) {
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: COMFY_UNET, weight_dtype: 'fp8_e4m3fn' } },
    2: { class_type: 'DualCLIPLoader', inputs: { clip_name1: 't5xxl_fp8_e4m3fn.safetensors', clip_name2: 'clip_l.safetensors', type: 'flux' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    5: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    6: {
      class_type: 'KSampler',
      inputs: {
        seed, steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1,
        model: ['1', 0], positive: ['4', 0], negative: ['4', 0], latent_image: ['5', 0],
      },
    },
    7: { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['3', 0] } },
    8: { class_type: 'SaveImage', inputs: { filename_prefix: 'ai_os', images: ['7', 0] } },
  }
}

export async function comfyPing(signal) {
  try {
    const { res } = await send(getEndpoints().comfyEffective, '/system_stats', { signal }, 2500, 'ComfyUI')
    return res.ok
  } catch {
    return false
  }
}

/**
 * توليد صورة عبر ComfyUI المحلي. يرمي خطأً عند أي تعذّر ليتحوّل المتصل إلى
 * مزوّد الصور الاحتياطي.
 */
function comfyOptions(info, node, input) {
  const spec = info?.[node]?.input?.required?.[input]
  if (Array.isArray(spec) && Array.isArray(spec[0])) return spec[0]
  return Array.isArray(spec) ? spec : []
}

/* يختار وركفلوي يناسب النماذج المثبتة فعليًا على جهاز المستخدم:
 * Flux (UNET) إن وُجد، وإلا أول Checkpoint متوفر (SDXL/SD1.5/أي نموذج محلي). */
function buildComfyWorkflow(prompt, seed, info) {
  const unets = comfyOptions(info, 'UNETLoader', 'unet_name')
  const fluxUnet = unets.find((u) => /flux/i.test(u)) || (unets.includes(COMFY_UNET) ? COMFY_UNET : null)
  const pick = (arr, rx) => arr.find((x) => rx.test(x)) || arr[0] || ''
  if (fluxUnet && info?.DualCLIPLoader) {
    const workflow = comfyWorkflow(prompt, seed)
    workflow['1'].inputs.unet_name = fluxUnet
    workflow['2'].inputs.clip_name1 = pick(comfyOptions(info, 'DualCLIPLoader', 'clip_name1'), /t5xxl/i) || workflow['2'].inputs.clip_name1
    workflow['2'].inputs.clip_name2 = pick(comfyOptions(info, 'DualCLIPLoader', 'clip_name2'), /clip_l/i) || workflow['2'].inputs.clip_name2
    const vae = pick(comfyOptions(info, 'VAELoader', 'vae_name'), /ae\.safetensors/i)
    if (vae) workflow['3'].inputs.vae_name = vae
    if (!/schnell/i.test(fluxUnet)) workflow['6'].inputs.steps = 20
    return workflow
  }
  const ckpts = comfyOptions(info, 'CheckpointLoaderSimple', 'ckpt_name')
  if (ckpts.length) {
    return {
      1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpts[0] } },
      2: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['1', 1] } },
      3: { class_type: 'CLIPTextEncode', inputs: { text: 'blurry, low quality, distorted', clip: ['1', 1] } },
      4: { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
      5: { class_type: 'KSampler', inputs: { seed, steps: 25, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } },
      6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
      7: { class_type: 'SaveImage', inputs: { filename_prefix: 'ai_os', images: ['6', 0] } },
    }
  }
  return comfyWorkflow(prompt, seed)
}

export async function comfyGenerate(prompt, { signal } = {}) {
  const base = getEndpoints().comfyEffective
  const clientId = `aios-${Date.now()}`
  let info = null
  let activeBase = base
  try {
    const infoRes = await send(base, '/object_info', { signal }, 8000, 'ComfyUI')
    activeBase = infoRes.base
    if (infoRes.res.ok) info = await infoRes.res.json()
  } catch { /* fall back to the default Flux workflow below */ }
  const { res } = await send(
    activeBase,
    '/prompt',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: buildComfyWorkflow(prompt, Math.floor(Math.random() * 1e9), info), client_id: clientId }),
      signal,
    },
    20000,
    'ComfyUI',
  )
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.text()).slice(0, 200) } catch { /* ignore */ }
    throw new LocalError(detail || `ComfyUI رفض الطلب (${res.status})`, 'COMFY_REJECTED')
  }
  const { prompt_id: promptId } = await res.json()
  if (!promptId) throw new LocalError('ComfyUI لم يُرجع معرّف المهمة', 'COMFY_NO_ID')

  const deadline = Date.now() + 180000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500))
    let hres
    try {
      hres = (await send(activeBase, `/history/${promptId}`, { signal }, 8000, 'ComfyUI')).res
    } catch {
      continue
    }
    if (!hres.ok) continue
    const history = await hres.json()
    const entry = history?.[promptId]
    if (!entry) continue
    const outputs = entry.outputs || {}
    for (const nodeId of Object.keys(outputs)) {
      const imgs = outputs[nodeId]?.images
      if (imgs?.length) {
        const img = imgs[0]
        const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder || '', type: img.type || 'output' })
        const viewPath = `/view?${q.toString()}`
        const imageResponse = await send(activeBase, viewPath, { signal }, 30000, 'صورة ComfyUI')
        if (!imageResponse.res.ok) throw new LocalError(`تعذّر تحميل الصورة من ComfyUI (${imageResponse.res.status})`, 'COMFY_VIEW_FAILED')
        if (activeBase.startsWith(cfg.pc)) {
          const blob = await imageResponse.res.blob()
          if (!blob.type.startsWith('image/')) throw new LocalError('رد ComfyUI ليس ملف صورة صالحاً', 'COMFY_VIEW_INVALID')
          return await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = () => reject(new LocalError('تعذّر تجهيز صورة ComfyUI للعرض', 'COMFY_VIEW_READ_FAILED'))
            reader.readAsDataURL(blob)
          })
        }
        return `${activeBase}${viewPath}`
      }
    }
    if (entry.status?.status_str === 'error') throw new LocalError('فشل التوليد داخل ComfyUI', 'COMFY_FAILED')
  }
  throw new LocalError('انتهت مهلة التوليد في ComfyUI', 'COMFY_TIMEOUT')
}

/** يترجم وصف الصورة العربي محلياً عند توفر نموذج Ollama؛ يعيد الوصف الأصلي بوضوح عند تعذر الترجمة. */
export async function translateImagePrompt(prompt, model, signal) {
  const original = String(prompt || '').trim()
  if (!/[\u0600-\u06FF]/.test(original)) return { prompt: original, translated: false, warning: '' }
  if (!model) return { prompt: original, translated: false, warning: 'لا يوجد نموذج محلي محدد لترجمة الوصف.' }
  try {
    const result = await ollamaChat({
      model,
      messages: [
        { role: 'system', content: 'Translate the user image-generation prompt into concise, natural English. Return only the translated prompt, with no explanation, quotation marks, or preamble.' },
        { role: 'user', content: original },
      ],
      temperature: 0.1,
      numCtx: 4096,
      signal,
    })
    const translatedPrompt = result.trim().replace(/^['"“”]+|['"“”]+$/g, '')
    if (!translatedPrompt) throw new Error('استجابة الترجمة فارغة')
    return { prompt: translatedPrompt, translated: true, warning: '' }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err
    return { prompt: original, translated: false, warning: 'تعذّرت الترجمة المحلية؛ استُخدم الوصف الأصلي كما كُتب.' }
  }
}

/* ─────────────────────── جسر التحكم بالكمبيوتر ─────────────────────── */

function pcBase() {
  return getEndpoints().pc
}

export async function pcPing(signal) {
  try {
    const { res } = await send(pcBase(), '/api/pc/ping', { signal }, 3000, 'جسر التحكم')
    if (!res.ok) return false
    const data = await res.json().catch(() => ({}))
    return data?.ok !== false && Number(data?.version || 0) >= BRIDGE_VERSION
  } catch {
    return false
  }
}

export async function pcInfo(signal) {
  try {
    const { res } = await send(pcBase(), '/api/pc/ping', { signal }, 4000, 'جسر التحكم')
    if (!res.ok) return null
    return await res.json().catch(() => null)
  } catch {
    return null
  }
}

export async function pcExec(command, signal, { cwd, shell } = {}) {
  const { res } = await send(
    pcBase(),
    '/api/pc/exec',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, cwd: cwd || undefined, shell: shell || undefined }),
      signal,
    },
    180000,
    'جسر التحكم',
  )
  const raw = await res.text()
  let data = null
  try { data = JSON.parse(raw) } catch { /* نص خام */ }
  if (!res.ok) {
    throw new LocalError(data?.error || raw.slice(0, 300) || `فشل التنفيذ (${res.status})`, 'EXEC_FAILED')
  }
  if (data) {
    return {
      output: data.output ?? [data.stdout, data.stderr].filter(Boolean).join('\n'),
      code: data.code ?? data.exitCode ?? 0,
      cwd: data.cwd || '',
    }
  }
  return { output: raw, code: 0, cwd: '' }
}

export async function pcFile(payload, signal) {
  const { res } = await send(
    pcBase(),
    '/api/pc/file',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal },
    45000,
    'جسر التحكم',
  )
  const raw = await res.text()
  let data = null
  try { data = JSON.parse(raw) } catch { /* ignore */ }
  if (!res.ok) throw new LocalError(data?.error || raw.slice(0, 300) || `فشل الطلب (${res.status})`, 'FILE_FAILED')
  return data || { ok: true, content: raw }
}

/**
 * عمليات متقدمة على الكمبيوتر: الفأرة، لوحة المفاتيح، النوافذ، العمليات،
 * الحافظة، الصوت، ولقطات الشاشة — كلها عبر الجسر المحلي.
 */
export async function pcDo(payload, signal) {
  const { res } = await send(
    pcBase(),
    '/api/pc/do',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal,
    },
    120000,
    'جسر التحكم',
  )
  const raw = await res.text()
  let data = null
  try { data = JSON.parse(raw) } catch { /* نص خام */ }
  if (!res.ok || data?.ok === false) {
    throw new LocalError(data?.error || raw.slice(0, 300) || `فشل الطلب (${res.status})`, 'PC_DO_FAILED')
  }
  return data || { ok: true, output: raw }
}

/** الإصدار الأدنى المدعوم حالياً هو v10؛ يعيد رقم الجسر الذي أجاب عن ping. */
export async function pcVersion(signal) {
  const info = await pcInfo(signal)
  return Number(info?.version || 0)
}

/* ─────────────────────────── التشخيص الذكي ─────────────────────────── */

const HINTS = {
  ollama: () => ([
    `set OLLAMA_ORIGINS=${appOrigin()}  (Windows · CMD)`,
    `$env:OLLAMA_ORIGINS="${appOrigin()}" (Windows · PowerShell)`,
    `OLLAMA_ORIGINS=${appOrigin()} ollama serve (macOS · Linux)`,
  ]),
  comfy: () => ([
    `python main.py --enable-cors-header "${appOrigin()}"`,
    'أو شغّل جسر التحكم وفعّل «تمرير الطلبات عبر الجسر»',
  ]),
  pc: () => ([
    `نزّل ${BRIDGE_FILENAME} (v${BRIDGE_VERSION}) من مركز الاتصال، أوقف النسخة القديمة ثم نفّذ: node ${BRIDGE_FILENAME}`,
    'تحقّق من أن نافذة الجسر تعرض v10؛ لا تشغّل النسختين معاً على المنفذ نفسه.',
  ]),
}

/**
 * تشخيص كامل لخدمة محلية: هل الخدمة تعمل؟ هل المشكلة CORS؟ ما الخطوة التالية؟
 * يعيد خطوات حقيقية لا رسائل عامة.
 */
export async function diagnose(target = 'ollama') {
  const ep = getEndpoints()
  const map = {
    ollama: { label: 'Ollama', base: ep.ollamaEffective, path: '/api/tags', parse: async (res) => {
      const d = await res.json().catch(() => ({}))
      return `${(d.models || []).length} نموذج مثبّت`
    } },
    comfy: { label: 'ComfyUI', base: ep.comfyEffective, path: '/system_stats', parse: async () => 'الخادم يستجيب' },
    pc: { label: 'جسر التحكم', base: ep.pc, path: '/api/pc/ping', parse: async (res) => {
      const d = await res.json().catch(() => ({}))
      return { version: Number(d.version || 0), release: String(d.release || ''), platform: String(d.platform || '') }
    } },
  }
  const spec = map[target]
  if (!spec) throw new LocalError('هدف تشخيص غير معروف', 'BAD_TARGET')

  const steps = []
  let ok = false
  let corsBlocked = false
  let detail = ''

  try {
    const { res, base } = await send(spec.base, spec.path, {}, 4500, spec.label)
    if (res.ok) {
      const parsed = await spec.parse(res)
      if (target === 'pc') {
        const actualVersion = Number(parsed?.version || 0)
        ok = actualVersion >= BRIDGE_VERSION
        detail = ok
          ? `${parsed.release || 'AIOS Bridge'} · v${actualVersion} · النظام ${parsed.platform || 'غير معروف'}`
          : `الجسر يجيب لكن إصداره v${actualVersion} قديم؛ المطلوب v${BRIDGE_VERSION}. نزّل ${BRIDGE_FILENAME} وأوقف النسخة القديمة قبل تشغيله.`
        steps.push({ label: ok ? 'إصدار الجسر' : 'تحديث مطلوب', ok, detail: `${detail} — ${base}` })
      } else {
        ok = true
        detail = parsed
        steps.push({ label: 'قراءة الرد من الخدمة', ok: true, detail: `${detail} — ${base}` })
      }
    } else {
      detail = `الخدمة ردّت بالرمز ${res.status}`
      steps.push({ label: 'قراءة الرد من الخدمة', ok: false, detail })
    }
  } catch (err) {
    steps.push({ label: 'اتصال مباشر', ok: false, detail: err?.message || 'فشل الاتصال' })

    // هل ينجح الطلب عبر جسر التحكم؟ إن نعم فالحل جاهز بضغطة.
    const viaBridge = relayPathFor(spec.base)
    if (viaBridge) {
      try {
        const r2 = await attemptVia(viaBridge, spec.path)
        if (r2) {
          relaySuccessAt = Date.now()
          ok = true
          detail = 'عبر الجسر'
          steps.push({
            label: 'تمرير عبر جسر التحكم',
            ok: true,
            detail: `نجح الاتصال عبر ${cfg.pc} — سأستخدم الجسر تلقائياً، ولا تحتاج لتغيير أي إعداد`,
          })
          if (spec.parse) detail = await spec.parse(r2)
        }
      } catch { /* الجسر غير مشغّل */ }
    }

    if (ok) return {
      target, label: spec.label, ok, corsBlocked, detail, base: spec.base,
      steps, hints: [], origin: appOrigin(), viaBridge: true, bridge: cfg.pc,
    }

    const probe = await probeReachable(`${spec.base}${spec.path}`, 4500)
    if (probe.reachable) {
      corsBlocked = true
      detail = 'CORS'
      steps.push({ label: 'فحص وصول منخفض المستوى', ok: true, detail: 'الخدمة تعمل فعلاً — المتصفح يمنع قراءة الرد (CORS / شبكة خاصة)' })
    } else {
      const alt = altBase(spec.base)
      if (alt) {
        const p2 = await probeReachable(`${alt}${spec.path}`, 3000)
        if (p2.reachable) {
          corsBlocked = true
          steps.push({ label: 'عنوان بديل', ok: true, detail: `${alt} يستجيب — استخدم هذا العنوان في مركز الاتصال` })
        } else {
          steps.push({ label: 'فحص وصول منخفض المستوى', ok: false, detail: 'لا استجابة على العنوان أو البديل — الخدمة غير مشغّلة' })
        }
      } else {
        steps.push({ label: 'فحص وصول منخفض المستوى', ok: false, detail: 'لا استجابة — الخدمة غير مشغّلة على هذا المنفذ' })
      }
    }
  }

  return {
    target,
    label: spec.label,
    ok,
    corsBlocked,
    detail,
    base: spec.base,
    steps,
    hints: ok ? [] : HINTS[target]?.() || [],
    origin: appOrigin(),
    bridge: cfg.pc,
  }
}

/* ─────────────────────────── المحرّك السحابي ─────────────────────────── */

/** أوضاع سلوكية جاهزة (أساليب رد) تُطبَّق كتعليمات إضافية على أي نموذج سحابي مختار. */
export const CLOUD_PROFILES = [
  {
    id: 'balanced',
    name: 'متوازن',
    icon: 'Compass',
    desc: 'الافتراضي — دقة وإيجاز بتوازن',
    sys: '',
  },
  {
    id: 'fast',
    name: 'سريع',
    icon: 'Zap',
    desc: 'أقصر إجابة ممكنة بلا مقدمات',
    sys: 'كن شديد الإيجاز: أجب في أقصر صيغة تُفيد، بلا مقدمات ولا تلخيص ختامي. استخدم النقاط حين تساعد.',
  },
  {
    id: 'deep',
    name: 'تحليل عميق',
    icon: 'Brain',
    desc: 'تفكيك المشكلة وذكر الافتراضات',
    sys: 'حلّل بعمق: فكّك السؤال، اذكر افتراضاتك صراحة، اعرض الخيارات والمقايضات، ثم توصية واحدة واضحة. ميّز الحقائق عن الترجيحات واذكر ما يلزم للتحقق.',
  },
  {
    id: 'creative',
    name: 'إبداعي',
    icon: 'Sparkles',
    desc: 'أفكار متنوعة ونبرة حيّة',
    sys: 'كن مبدعاً وجريئاً في الطرح: قدّم زوايا غير متوقعة، واستعارات، وأمثلة حيّة، ونوّع بين الخيارات. التزم بالدقة في الحقائق دون تكلف.',
  },
  {
    id: 'coder',
    name: 'مبرمج',
    icon: 'Terminal',
    desc: 'كود أولاً ثم شرح قصير',
    sys: 'أنت مساعد برمجة عملي: ابدأ بالكود العامل الكامل (بلا اختصارات "..." )، ثم شرح موجز للقرارات، ثم كيف يُشغَّل ويُختبر. اذكر أي فرضية تقنية.',
  },
  {
    id: 'teacher',
    name: 'معلّم',
    icon: 'GraduationCap',
    desc: 'شرح تدريجي بأسئلة تحقّق',
    sys: 'أنت معلّم صبور: اشرح من الأساس بمثال، ثم طبقة أعمق، ثم سؤال تحقّق قصير في النهاية. بلا مصطلحات غير مشروحة.',
  },
]

export function findCloudProfile(id) {
  return CLOUD_PROFILES.find((p) => p.id === id) || CLOUD_PROFILES[0]
}

export function cloudProfileSystem(id) {
  const p = findCloudProfile(id)
  return p?.sys ? `\n\n[مسار النموذج السحابي: ${p.name}]\n${p.sys}` : ''
}

function toAiMessages(system, messages) {
  const out = []
  for (const m of messages) {
    if (m.role === 'system') continue
    const content = Array.isArray(m.content) ? m.content.join('\n') : String(m.content ?? '')
    if (!content.trim()) continue
    out.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content })
  }
  return out
}

export async function cloudChat({ provider, system, messages, onToken, profile, model, signal, grounding }) {
  const history = toAiMessages(system, messages).slice(-24)
  const sys = profile ? `${system || ''}${cloudProfileSystem(profile)}` : system
  const res = await keyedCloudChat({
    provider: provider || 'pollinations',
    model: model || 'openai-fast',
    system: sys,
    messages: history,
    signal,
    onToken: onToken || undefined,
    grounding: grounding === true,
  })
  if (!onToken) onToken?.(res)
  return res
}

export async function cloudVision({ prompt, imageUrls }) {
  void prompt
  void imageUrls
  throw new LocalError('تحليل الصور السحابي غير متاح حاليًا. استخدم نموذج Ollama يدعم الرؤية محليًا.', 'VISION_NOT_CONFIGURED')
}

export async function cloudImage(prompt) {
  void prompt
  throw new LocalError('توليد الصور السحابي غير مفعّل في هذه الإصدارة؛ التوليد المتاح محليًا عبر ComfyUI فقط. لا يُحوَّل الطلب تلقائيًا إلى خدمة صور خارجية.', 'IMAGE_NOT_CONFIGURED')
}

/* ─────────────── نماذج بمفتاح المستخدم الشخصي ─────────────── */

/** مفاتيح هؤلاء المزودين تبقى في ذاكرة الصفحة وتُرسل للخادم لاستخدامها مؤقتاً. */
export const CLOUD_PROVIDERS = [
  {
    id: 'pollinations',
    name: 'Pollinations — مجاني بلا مفتاح',
    keyHint: 'text.pollinations.ai',
    loginUrl: 'https://text.pollinations.ai/',
    ready: true,
    desc: 'نموذج سحابي مجاني بلا حساب ولا مفتاح (الطبقة المجهولة في Pollinations: قد يبطئ تحت الضغط وتُحد الطلبات المتزامنة، ولا ضمان استمرارية).',
    models: ['openai-fast'],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    keyHint: 'openrouter.ai/keys',
    loginUrl: 'https://openrouter.ai/keys',
    ready: false,
    desc: 'كتالوج نماذج متنوع؛ تتغير الأسعار والتوفر حسب النموذج وحسابك.',
    models: [],
  },
  {
    id: 'groq',
    name: 'Groq',
    keyHint: 'console.groq.com/keys',
    loginUrl: 'https://console.groq.com/keys',
    ready: false,
    desc: 'نماذج متوافقة مع OpenAI؛ الأسعار والحصص يحددها حساب Groq.',
    models: [],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    keyHint: 'aistudio.google.com/apikey',
    loginUrl: 'https://aistudio.google.com/apikey',
    ready: false,
    desc: 'نماذج Google التوليدية؛ قد تختلف الحصص والتسعير حسب المنطقة والحساب. يدعم بحث جوجل Grounding.',
    models: [],
  },
  {
    id: 'cerebras',
    name: 'Cerebras — سريع جدًا (مجاني)',
    keyHint: 'cloud.cerebras.ai',
    loginUrl: 'https://cloud.cerebras.ai/',
    ready: false,
    desc: 'استدلال فائق السرعة عبر Cerebras؛ طبقة مجانية بسقف طلبات، وتتوفر نماذج مفتوحة سريعة.',
    models: [],
  },
  {
    id: 'puter',
    name: 'Puter — مجاني بتوكن Puter (+500 نموذج)',
    keyHint: 'puter.com',
    loginUrl: 'https://puter.com/',
    ready: false,
    desc: 'أكثر من 500 نموذج عبر Puter؛ يحتاج توكن جلسة Puter صالحًا (بلا توكن يرجع المزوّد 401).',
    models: [],
  },
  {
    id: 'sambanova',
    name: 'SambaNova — مجاني (بمفتاح)',
    keyHint: 'cloud.sambanova.ai',
    loginUrl: 'https://cloud.sambanova.ai/',
    ready: false,
    desc: 'نماذج مفتوحة سريعة عبر SambaNova؛ طبقة مجانية بمفتاح مجاني من المنصة.',
    models: [],
  },
  {
    id: 'openai',
    name: 'OpenAI (بمفتاحك)',
    keyHint: 'platform.openai.com/api-keys',
    loginUrl: 'https://platform.openai.com/api-keys',
    ready: false,
    desc: 'نماذج OpenAI الرسمية بمفتاحك؛ التسعير والحصص حسب حسابك.',
    models: [],
  },
]

export function findCloudProvider(id) {
  return CLOUD_PROVIDERS.find((p) => p.id === id) || CLOUD_PROVIDERS[0]
}

/** محادثة عبر مفتاح المستخدم الشخصي؛ لا يمر المفتاح في إعدادات التطبيق أو خادمه. */
export async function keyedCloudChat({ provider, model, system, messages, signal, onToken, grounding }) {
  const p = findCloudProvider(provider)
  const apiKey = readProviderKey(p.id)
  // Gemini may be configured server-side via GEMINI_API_KEY env (never in
  // the browser) — in that case an empty user key is allowed through and
  // the server decides; Pollinations is keyless by design; other providers
  // always require the user's key.
  if (!apiKey && p.id !== 'gemini' && p.id !== 'pollinations') throw new LocalError('أضف مفتاحك الشخصي في إعدادات النماذج أولاً.', 'KEY_REQUIRED')
  if (signal?.aborted) throw new LocalError('أُلغي الطلب', 'ABORTED')
  const effectiveModel = p.id === 'pollinations' && !String(model || '').trim() ? 'openai-fast' : model
  if (onToken) return completeWithProviderStream({ providerId: p.id, apiKey, model: effectiveModel, system, messages, signal, onToken, grounding: grounding === true && p.id === 'gemini' })
  return completeWithProvider({ providerId: p.id, apiKey, model: effectiveModel, system, messages, signal, grounding: grounding === true && p.id === 'gemini' })
}

/** يجلب الكتالوج الحي باستخدام مفتاح محفوظ في جلسة هذا المتصفح فقط. */
export async function keyedCloudCheck(provider) {
  const p = findCloudProvider(provider)
  try {
    const apiKey = readProviderKey(p.id)
    if (!apiKey && p.id !== 'pollinations') return { ok: false, models: [], code: 'KEY_REQUIRED', error: 'أدخل مفتاحك الشخصي في هذا المتصفح أولاً.' }
    const models = await fetchProviderModels(p.id, apiKey)
    if (!models.length) return { ok: false, models: [], code: 'NO_CHAT_MODELS', error: 'لم يُرجع المزوّد نماذج متاحة للمحادثة النصية.' }
    return { ok: true, models: models.map((model) => model.id) }
  } catch (err) {
    return { ok: false, error: err?.message || 'تعذّر جلب النماذج من المزوّد.', code: err?.code || 'CLOUD_CHECK_FAILED' }
  }
}

/* ─────────────────────────── بحث الويب الحقيقي ─────────────────────────── */

const URL_RE = /https?:\/\/[^\s)\]\u060c\u061f"'<>]+/g

export function extractUrls(text) {
  const found = String(text || '').match(URL_RE) || []
  const seen = new Set()
  const out = []
  for (const raw of found) {
    const url = raw.replace(/[.,;:]+$/, '')
    let host = ''
    try { host = new URL(url).hostname.replace(/^www\./, '') } catch { continue }
    if (!host || seen.has(host)) continue
    seen.add(host)
    out.push({ url, host })
  }
  return out
}

/**
 * جلب معلومات حديثة فعلياً من الويب ثم إرجاعها كنص مرجعي.
 * يُستخدم مع النماذج المحلية التي لا تصل إلى الشبكة: النتائج تُضخّ في سياقها.
 */
export async function webLookup(query, { signal, deep = false, groundingFallback = false, askModel } = {}) {
  let warning = ''
  if (signal?.aborted) throw new LocalError('أُلغي البحث', 'ABORTED')
  /* بحث عميق متعدد المنصات أولًا (SearXNG الأساسي عبر deepWebSearch): يخطّط
   * الاستعلامات (أجزاء السؤال)، يبحث في SearXNG/ويكيبيديا/الأخبار/بحث الويب/
   * المواقع الرسمية بالتوازي، يُقيّم الصلة والتغطية، ويُعيد الصياغة عند ضعف
   * الصلة — ثم يُرجع حزمة مصادر مصنّفة بدل مصدر واحد. */
  try {
    const deepRes = await deepWebSearch(query, { signal, deep, askModel })
    if (deepRes?.notes) {
      // تمرير kind لتصنيف النتائج المباشرة (طقس/عملات/وقت) كإجابات فورية في المحادثة
      return { notes: deepRes.notes, sources: deepRes.sources || [], raw: deepRes.notes, via: deepRes.kind || 'web-deep', data: deepRes, warning: '', kind: deepRes.kind }
    }
  } catch { /* fall through to single-source research below */ }
  // احتياطي Grounding: عند فشل البحث العميق وطلب العميل ذلك، يُعلَم المستدعي
  // عبر kind='needs-grounding' ليرسل السؤال إلى Gemini بـ google_search.
  if (groundingFallback && !signal?.aborted) {
    return { notes: '', sources: [], raw: '', via: 'needs-grounding', data: null, warning: 'يتطلب احتياطي بحث جوجل (Gemini Grounding)', kind: 'needs-grounding' }
  }
  if (signal?.aborted) throw new LocalError('أُلغي البحث', 'ABORTED')
  /* البحث العام (روابط صريحة عبر Jina ثم DuckDuckGo): احتياط عند فشل العميق. */
  try {
    const web = await webResearch(query, { signal })
    if (web?.notes) return { notes: web.notes, sources: web.sources || [], raw: web.notes, via: web.kind || 'web', data: web.data || null, warning: '' }
  } catch { /* fall through to weather/encyclopedia sources below */ }
  if (signal?.aborted) throw new LocalError('أُلغي البحث', 'ABORTED')
  try {
    const live = await liveSearch(query)
    if (signal?.aborted) throw new LocalError('أُلغي البحث', 'ABORTED')
    if (live && live.notes) {
      return { notes: live.notes, sources: live.sources || [], raw: live.notes, via: live.kind, data: live.data || null, warning: '' }
    }
  } catch (err) {
    if (err?.code === 'HOST_NOT_APPROVED') warning = 'مصادر البحث المباشر بانتظار موافقة مالك التطبيق'
    else if (err?.code === 'SECRET_MISSING') warning = 'البحث المباشر يحتاج مفتاحاً من مالك التطبيق'
    else if (err?.code === 'QUOTA_EXCEEDED') warning = 'نفد سقف طلبات البحث لهذا اليوم'
  }

  if (signal?.aborted) throw new LocalError('أُلغي البحث', 'ABORTED')
  throw new LocalError(
    warning || 'لم تُرجع مصادر البحث المباشر معلومات لهذه العبارة. لم أستخدم نموذجاً سحابياً بديلاً؛ أعد صياغة البحث أو أوقف البحث المباشر.',
    'WEB_EMPTY',
  )
}

/* ────────────────────────── أدوات مساعدة ────────────────────────── */

export function formatBytes(n) {
  if (!n || n < 0) return '0 ب'
  const units = ['ب', 'ك.ب', 'م.ب', 'ج.ب', 'ت.ب']
  let i = 0
  let v = n
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`
}

export function formatSpeed(bytesPerSec) {
  if (!bytesPerSec || bytesPerSec < 1) return '—'
  return `${formatBytes(bytesPerSec)}/ث`
}

export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—'
  if (seconds < 60) return `${Math.round(seconds)} ث`
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  if (m < 60) return `${m} د ${s} ث`
  const h = Math.floor(m / 60)
  return `${h} س ${m % 60} د`
}

export async function fileToBase64(url) {
  const res = await fetch(url)
  const blob = await res.blob()
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}
