/**
 * ملاءمة النماذج المحلية لقدرات الجهاز الحقيقية — حتى لا يعلّق الحاسوب.
 *
 * يجمع معلومات الجهاز من المتصفح (أنوية، ذاكرة تقريبية، اسم كرت الشاشة عبر WebGL)
 * ومن جسر التحكم بالكمبيوتر عند توفره (RAM كلّي/حر، VRAM عبر nvidia-smi أو CIM،
 * اسم المعالج وأنويته). ثم يقدّر الذاكرة التي سيحتاجها كل نموذج Ollama:
 *   الأوزان (من حجم الملف الحقيقي أو عدد البارامترات × بايتات التكميم)
 *   + كاش KV حسب طول السياق + هامش تشغيل.
 * ويصنّفه: مثالي (كامل على الـVRAM) / مناسب (توزيع آمن VRAM+RAM) /
 * ثقيل (قد يبطئ الجهاز) / خطير (لا يُشغَّل — سيضغط الذاكرة ويعلّق الجهاز).
 * كل الأرقام تقديرات محافظة بهوامش أمان حسب «وضع الذاكرة» المختار.
 */

const PROFILE_KEY = 'aios_device_profile_v1'
const MODE_KEY = 'aios_memory_mode_v1'

export const MEMORY_MODES = {
  safe: { label: 'متحفظ', ramFreeFrac: 0.5, vramFreeFrac: 0.7, desc: 'يترك نصف الذاكرة الحرة للجهاز — الأأمن مع برامج أخرى تعمل' },
  balanced: { label: 'متوازن', ramFreeFrac: 0.65, vramFreeFrac: 0.85, desc: 'الافتراضي — توازن بين الأداء وسلامة الجهاز' },
  max: { label: 'أقصى أداء', ramFreeFrac: 0.8, vramFreeFrac: 0.95, desc: 'يستغل معظم الذاكرة الحرة — قد يبطئ برامج أخرى' },
}

export function getMemoryMode() {
  try {
    const m = localStorage.getItem(MODE_KEY)
    return MEMORY_MODES[m] ? m : 'balanced'
  } catch { return 'balanced' }
}

export function setMemoryMode(mode) {
  try { localStorage.setItem(MODE_KEY, MEMORY_MODES[mode] ? mode : 'balanced') } catch { /* ignore */ }
}

/** عدد البارامترات بالمليار من حقول Ollama أو من اسم النموذج (qwen2.5-coder:7b ← 7). */
export function parseParamsB(model) {
  if (!model) return null
  const fromField = Number.parseFloat(String(model.params || '').replace(/[^0-9.]/g, ''))
  if (Number.isFinite(fromField) && fromField > 0) return fromField
  const name = String(model.name || '')
  const tag = name.includes(':') ? name.slice(name.lastIndexOf(':') + 1) : name
  const inTag = /(\d+(?:\.\d+)?)\s*b(?:$|[^a-z0-9])/i.exec(tag)
  if (inTag) return Number.parseFloat(inTag[1])
  const inName = /(\d+(?:\.\d+)?)\s*b(?:$|[^a-z0-9])/i.exec(name)
  if (inName) return Number.parseFloat(inName[1])
  return null
}

function quantBytesPerParam(quant = '') {
  const q = String(quant).toLowerCase()
  if (q.includes('f32')) return 4
  if (q.includes('f16')) return 2
  if (q.includes('q8')) return 1.05
  if (q.includes('q6')) return 0.8
  if (q.includes('q5')) return 0.68
  if (q.includes('q3')) return 0.42
  if (q.includes('q2')) return 0.35
  return 0.57 // Q4_K_M الافتراضي في معظم نماذج Ollama
}

/**
 * تقدير ذاكرة نموذج عند طول سياق معين (GB).
 * kvGB تقريبي خطي مع عدد البارامترات وحجم السياق (كاش KV بنصف دقة تقريبًا).
 */
export function estimateFootprint(model, numCtx = 8192) {
  const ctx = Math.max(1024, Number(numCtx) || 8192)
  const paramsB = parseParamsB(model)
  let weightsGB = null
  if (Number(model?.gb) > 0) weightsGB = Number(model.gb)
  else if (Number(model?.size) > 0) weightsGB = Number(model.size) / 1e9
  else if (paramsB) weightsGB = paramsB * quantBytesPerParam(model?.quant)
  if (weightsGB == null || !Number.isFinite(weightsGB)) return null
  const kvGB = paramsB ? paramsB * 0.055 * (ctx / 8192) : weightsGB * 0.08 * (ctx / 8192)
  const overheadGB = 0.35
  return {
    weightsGB: round2(weightsGB),
    kvGB: round2(kvGB),
    overheadGB,
    totalGB: round2(weightsGB * 1.07 + kvGB + overheadGB),
    paramsB,
  }
}

function round2(n) { return Math.round(Number(n) * 100) / 100 }

export function budgetsFor(device, mode = getMemoryMode()) {
  const m = MEMORY_MODES[mode] || MEMORY_MODES.balanced
  if (!device) return { ramBudgetGB: null, vramBudgetGB: null }
  const vramBudgetGB = device.freeVramGB != null && device.freeVramGB > 0
    ? round2(device.freeVramGB * m.vramFreeFrac)
    : (device.vramGB ? round2(device.vramGB * 0.75 * m.vramFreeFrac / 0.85 * 0.85) : null)
  const ramBudgetGB = device.freeRamGB != null && device.freeRamGB > 0
    ? round2(device.freeRamGB * m.ramFreeFrac)
    : (device.ramGB ? round2(device.ramGB * 0.45 * (m.ramFreeFrac / 0.65)) : null)
  return { ramBudgetGB, vramBudgetGB }
}

const CTX_STEPS = [65536, 32768, 16384, 8192, 4096]

/** أكبر طول سياق آمن ضمن الميزانية المستهدفة (VRAM إن اتسع للأوزان، وإلا RAM). */
export function recommendedContext(model, device, mode = getMemoryMode()) {
  const { ramBudgetGB, vramBudgetGB } = budgetsFor(device, mode)
  const probe = estimateFootprint(model, 4096)
  if (!probe) return 8192
  const target = (vramBudgetGB != null && probe.weightsGB <= vramBudgetGB) ? vramBudgetGB : ramBudgetGB
  if (target == null) return 8192
  for (const ctx of CTX_STEPS) {
    const fp = estimateFootprint(model, ctx)
    if (fp && fp.totalGB <= target) return ctx
  }
  return 4096
}

export const FIT_TIERS = {
  ideal: { label: 'مثالي على جهازك', short: 'مثالي', tone: 'emerald' },
  ok: { label: 'مناسب — آمن على الجهاز', short: 'مناسب', tone: 'sky' },
  reduced: { label: 'يعمل بسياق مخفّض آمن', short: 'بسياق مخفّض', tone: 'amber' },
  tight: { label: 'ثقيل على جهازك', short: 'ثقيل', tone: 'amber' },
  risk: { label: 'خطير على الجهاز', short: 'خطير', tone: 'rose' },
  unknown: { label: 'ملاءمة غير معروفة', short: 'غير معروف', tone: 'slate' },
}

/**
 * تقييم نموذج واحد مقابل جهاز معين عند سياق مفترض.
 * Ollama يوزع الأوزان بين VRAM (بقدر المتاح) والرام، لذا نحسب حاجة الرام الفعلية
 * = البصمة الكلية − ما يسعه كرت الشاشة، ونقارنها بميزانية الرام الآمنة.
 * النماذج الكبيرة قد تعمل بسياق مخفّض (4096) بدل منعها كليًا ما دامت تتسع جسديًا.
 */
export function assessModel(model, device, { numCtx = 8192, mode } = {}) {
  const fp = estimateFootprint(model, numCtx)
  const base = { footprint: fp, recommendedCtx: recommendedContext(model, device, mode) }
  if (!fp || !device || (device.ramGB == null && device.freeRamGB == null && device.vramGB == null && device.freeVramGB == null)) {
    return { ...base, tier: 'unknown', reason: 'لا توجد بيانات ذاكرة كافية بعد — اكتشف قدرات الجهاز أولاً.' }
  }
  const { ramBudgetGB, vramBudgetGB } = budgetsFor(device, mode)
  const total = fp.totalGB
  const gpuPortion = vramBudgetGB != null ? Math.min(vramBudgetGB, fp.weightsGB * 1.07) : 0
  const ramNeed = round2(total - gpuPortion)
  const freeRam = device.freeRamGB != null ? Number(device.freeRamGB) : device.ramGB
  if (vramBudgetGB != null && total <= vramBudgetGB) {
    return { ...base, tier: 'ideal', ramNeedGB: ramNeed, reason: `يحتاج نحو ‎${total}‎ ج.ب عند سياق ‎${Number(numCtx).toLocaleString('en-US')}‎ — يتسع كاملًا في ذاكرة كرت الشاشة المتاحة بميزانية ‎${vramBudgetGB}‎ ج.ب.` }
  }
  if (ramBudgetGB != null && ramNeed <= ramBudgetGB) {
    return { ...base, tier: 'ok', ramNeedGB: ramNeed, reason: `يحتاج نحو ‎${total}‎ ج.ب (‏‎${gpuPortion}‎ ج.ب على كرت الشاشة والباقي رام ~‎${ramNeed}‎ ج.ب) — ضمن ميزانية الرام الآمنة ‎${ramBudgetGB}‎ ج.ب؛ آمن لكنه أبطأ من الكامل على الـGPU.` }
  }
  // لا يتسع بالسياق المطلوب: جرّب أصغر سياق آمن (4096)
  const fpMin = estimateFootprint(model, 4096)
  const ramNeedMin = fpMin ? round2(fpMin.totalGB - gpuPortion) : null
  if (ramBudgetGB != null && ramNeedMin != null && ramNeedMin <= ramBudgetGB) {
    return { ...base, tier: 'reduced', ramNeedGB: ramNeedMin, recommendedCtx: 4096, reason: `يعمل بأمان بسياق مخفّض 4,096 رمز: يحتاج رامًا نحو ‎${ramNeedMin}‎ ج.ب بعد توزيع ‎${gpuPortion}‎ ج.ب على كرت الشاشة — أبطأ لكن دون ضغط على الجهاز. سيُقصّ السياق تلقائيًا وستُفرغ النماذج الأخرى قبله.` }
  }
  if (ramBudgetGB != null && ramNeedMin != null && ramNeedMin <= ramBudgetGB * 1.3 && (freeRam == null || ramNeedMin <= freeRam * 0.9)) {
    return { ...base, tier: 'tight', ramNeedGB: ramNeedMin, recommendedCtx: 4096, reason: `ثقيل على جهازك: حتى بسياق 4,096 يحتاج رامًا نحو ‎${ramNeedMin}‎ ج.ب مقابل ميزانية آمنة ‎${ramBudgetGB}‎ ج.ب — سيعمل لكنه قد يبطئ الجهاز. أغلق البرامج الثقيلة (ComfyUI/الألعاب) قبل تشغيله.` }
  }
  return { ...base, tier: 'risk', ramNeedGB: ramNeedMin, reason: `يحتاج نحو ‎${ramNeedMin ?? total}‎ ج.ب رام حتى بأصغر سياق، وهو أكبر من ذاكرة الجهاز المتاحة فعليًا${freeRam != null ? ` (حر الآن ‎${freeRam}‎ ج.ب)` : ''} — تشغيله الآن قد يعلّق الحاسوب. حرّر ذاكرة (أغلق ComfyUI/الألعاب) ثم أعد اكتشاف الجهاز.` }
}

/** اختيار النموذج الأنسب لجهاز من قائمة مثبّتة (يستبعد نماذج التضمين). */
export function recommendModel(models, device, { numCtx = 8192, mode } = {}) {
  const usable = (models || []).filter((m) => m?.name && !/embed/i.test(m.name))
  const assessments = usable.map((m) => ({ model: m, assessment: assessModel(m, device, { numCtx, mode }) }))
  const rank = { ideal: 0, ok: 1, reduced: 2, tight: 3, unknown: 4, risk: 5 }
  const sorted = [...assessments].sort((a, b) => {
    const d = rank[a.assessment.tier] - rank[b.assessment.tier]
    if (d) return d
    // داخل نفس الدرجة: الأكبر قدرة (بارامترات) أولًا للدرجتين الجيدتين، والأخف للنبقيتين
    const pa = a.assessment.footprint?.paramsB || 0
    const pb = b.assessment.footprint?.paramsB || 0
    const good = a.assessment.tier === 'ideal' || a.assessment.tier === 'ok'
    return good ? pb - pa : (a.assessment.footprint?.totalGB || 9e9) - (b.assessment.footprint?.totalGB || 9e9)
  })
  const best = sorted[0] || null
  if (!best) return { model: null, assessment: null, assessments, reason: 'لا توجد نماذج مثبتة بعد.' }
  if (best.assessment.tier === 'risk') {
    return { model: null, assessment: best.assessment, assessments, reason: `كل النماذج المثبتة أكبر من ذاكرة هذا الجهاز الآمنة. الأقرب: ‎${best.model.name}‎ بحاجة ‎${best.assessment.footprint?.totalGB}‎ ج.ب — نزّل نموذجًا أصغر أو حرّر الذاكرة.` }
  }
  return { model: best.model, assessment: best.assessment, assessments, reason: `الأنسب لجهازك: ‎${best.model.name}‎ (${FIT_TIERS[best.assessment.tier].label}) بسياق موصى به ‎${best.assessment.recommendedCtx.toLocaleString('en-US')}‎ رمز.` }
}

/** معلومات جهاز من المتصفح فقط (بدون الجسر). */
export function browserDeviceInfo() {
  const nav = typeof navigator !== 'undefined' ? navigator : {}
  let gpuName = ''
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
    const ext = gl?.getExtension?.('WEBGL_debug_renderer_info')
    if (gl && ext) gpuName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
  } catch { /* WebGL غير متاح */ }
  return {
    cores: Number(nav.hardwareConcurrency) || null,
    ramGB: Number(nav.deviceMemory) || null, // ملحوظة: deviceMemory سقف تقريبي من المتصفح (≤8 غالبًا)
    freeRamGB: null,
    vramGB: null,
    freeVramGB: null,
    gpuName: gpuName || null,
    cpuName: null,
    source: 'browser',
    probedAt: new Date().toISOString(),
  }
}

export function loadCachedDeviceProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    return p && typeof p === 'object' ? p : null
  } catch { return null }
}

export function saveDeviceProfile(profile) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)) } catch { /* ignore */ }
  return profile
}

export function deviceKnown(device) {
  return Boolean(device && (device.ramGB != null || device.freeRamGB != null || device.vramGB != null || device.freeVramGB != null))
}

/** سكربت فحص الجهاز عبر جسر التحكم (PowerShell/Windows أو بدائي لغيره). يطبع JSON سطرًا واحدًا. */
export function buildBridgeProbeScript(platform) {
  if (platform === 'win32') {
    return [
      "$os = Get-CimInstance Win32_OperatingSystem",
      "$cs = Get-CimInstance Win32_ComputerSystem",
      "$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1",
      "$gpus = @()",
      "try {",
      "  $lines = & nvidia-smi --query-gpu=name,memory.total,memory.free --format=csv,noheader,nounits 2>$null",
      "  foreach ($line in $lines) { $p = $line -split ','; if ($p.Count -ge 3) { $gpus += [pscustomobject]@{ name = $p[0].Trim(); vramGB = [math]::Round([double]$p[1].Trim()/1024,2); freeVramGB = [math]::Round([double]$p[2].Trim()/1024,2) } } }",
      "} catch {}",
      "if ($gpus.Count -eq 0) {",
      "  Get-CimInstance Win32_VideoController | ForEach-Object { $gpus += [pscustomobject]@{ name = $_.Name; vramGB = if ($_.AdapterRAM) { [math]::Round($_.AdapterRAM/1GB,2) } else { $null }; freeVramGB = $null } }",
      "}",
      "[pscustomobject]@{ totalRamGB = [math]::Round($cs.TotalPhysicalMemory/1GB,2); freeRamGB = [math]::Round($os.FreePhysicalMemory/1MB,2); cpuName = $cpu.Name; cores = $cpu.NumberOfCores; logical = $cpu.NumberOfLogicalProcessors; gpus = $gpus } | ConvertTo-Json -Compress -Depth 3",
    ].join('; ')
  }
  // بدائي لأنظمة أخرى: أسطر key=value تُقرأ دفاعيًا
  return "free -m 2>/dev/null | awk '/Mem:/{print \"totalRamMB=\"$2; print \"freeRamMB=\"$4}'; nproc 2>/dev/null | awk '{print \"logical=\"$1}'; uname -m"
}

function parseBridgeProbe(output) {
  const text = String(output || '')
  const jsonStart = text.indexOf('{')
  if (jsonStart >= 0) {
    try {
      const j = JSON.parse(text.slice(jsonStart))
      const gpu = Array.isArray(j.gpus) ? j.gpus[0] : null
      return {
        ramGB: Number(j.totalRamGB) || null,
        freeRamGB: Number(j.freeRamGB) || null,
        cpuName: j.cpuName || null,
        cores: Number(j.logical || j.cores) || null,
        gpuName: gpu?.name || null,
        vramGB: Number(gpu?.vramGB) || null,
        freeVramGB: Number(gpu?.freeVramGB) || null,
      }
    } catch { /* تابع للتحليل النصي */ }
  }
  const kv = {}
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\w+)=(.+)$/.exec(line.trim())
    if (m) kv[m[1]] = m[2]
  }
  return {
    ramGB: kv.totalRamMB ? round2(Number(kv.totalRamMB) / 1024) : null,
    freeRamGB: kv.freeRamMB ? round2(Number(kv.freeRamMB) / 1024) : null,
    cpuName: null,
    cores: Number(kv.logical) || null,
    gpuName: null,
    vramGB: null,
    freeVramGB: null,
  }
}

/**
 * اكتشاف قدرات الجهاز: عبر الجسر إن توفر exec (pcExec)، وإلا من المتصفح.
 * exec: async (command) => outputString
 */
export async function detectDeviceProfile({ exec, platform } = {}) {
  const browser = browserDeviceInfo()
  if (typeof exec === 'function') {
    try {
      const out = await exec(buildBridgeProbeScript(platform || 'win32'))
      const probed = parseBridgeProbe(out)
      if (probed.ramGB || probed.cores || probed.vramGB) {
        return saveDeviceProfile({
          ...browser,
          ...Object.fromEntries(Object.entries(probed).filter(([, v]) => v != null)),
          source: 'bridge',
          probedAt: new Date().toISOString(),
        })
      }
    } catch { /* الجسر غير متصل — نكتفي بمعلومات المتصفح */ }
  }
  return saveDeviceProfile(browser)
}
