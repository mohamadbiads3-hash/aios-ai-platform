/* نماذج محلية للهاتف: تعمل داخل المتصفح (WebGPU/WASM) عبر Transformers.js،
 * تُنزّل مرة واحدة إلى مخزن الجهاز (Cache Storage) وتعمل بعدها دون إنترنت/مفاتيح.
 * التشغيل على الخيط الرئيسي (أثبت نجاحه في المتصفحات المدمجة) مع تجربة WebGPU أولًا ثم WASM. */

export const PHONE_MODELS = [
  {
    id: 'smollm2-135m',
    repo: 'onnx-community/SmolLM2-135M-Instruct-ONNX',
    label: 'SmolLM2 ‏135M — الأسرع',
    params: '135M',
    desc: 'أخف نموذج ممكن: تنزيل سريع وردود فورية على أي هاتف، جودة أساسية للأسئلة القصيرة والترجمة البسيطة.',
    sizeWebGpuMB: 112,
    sizeWasmMB: 129,
    minRamGB: 2,
    license: 'Apache-2.0',
  },
  {
    id: 'smollm2-360m',
    repo: 'onnx-community/SmolLM2-360M-Instruct-ONNX',
    label: 'SmolLM2 ‏360M — متوازن',
    params: '360M',
    desc: 'توازن ممتاز بين الحجم والجودة: محادثة واستنتاج أعمق من الأصغر بكثير، ما زال خفيفًا على الهواتف المتوسطة.',
    sizeWebGpuMB: 260,
    sizeWasmMB: 346,
    minRamGB: 3,
    license: 'Apache-2.0',
  },
  {
    id: 'qwen2.5-0.5b',
    repo: 'onnx-community/Qwen2.5-0.5B-Instruct-ONNX',
    label: 'Qwen2.5 ‏0.5B — الأجود متعدد اللغات',
    params: '0.5B',
    desc: 'أفضل جودة عربية/متعددة لغات في هذه الفئة مع سياق طويل (32K). الأنسب إن توفرت مساحة ورام كافيان.',
    sizeWebGpuMB: 461,
    sizeWasmMB: 488,
    minRamGB: 4,
    license: 'Apache-2.0',
  },
]

export async function detectPhoneRuntime() {
  const info = {
    hasWebGpu: false,
    webGpuAdapter: false,
    cores: typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 0) : 0,
    deviceMemoryGB: typeof navigator !== 'undefined' ? (navigator.deviceMemory || 0) : 0,
    storageEstimateMB: 0,
  }
  try {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      info.hasWebGpu = true
      const adapter = await navigator.gpu.requestAdapter()
      info.webGpuAdapter = Boolean(adapter)
    }
  } catch { /* ignore */ }
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate()
      info.storageEstimateMB = Math.round(((est.quota || 0) - (est.usage || 0)) / 1048576)
    }
  } catch { /* ignore */ }
  return info
}

export function recommendedPhoneModel(runtime) {
  if (!runtime) return PHONE_MODELS[0]
  const ram = runtime.deviceMemoryGB || 0
  const freeMB = runtime.storageEstimateMB || 0
  const fits = (m) => (ram === 0 || ram >= m.minRamGB) && (freeMB === 0 || freeMB >= m.sizeWebGpuMB + 200)
  const affordable = PHONE_MODELS.filter(fits)
  if (!affordable.length) return PHONE_MODELS[0]
  return affordable[affordable.length - 1]
}

const TRANSFORMERS_URL = 'https://esm.sh/@huggingface/transformers@3.7.1'
let tfPromise = null
function loadTransformers() {
  if (!tfPromise) tfPromise = import(/* @vite-ignore */ TRANSFORMERS_URL)
  return tfPromise
}

function friendlyError(err) {
  const raw = String(err?.message || err || '')
  if (/^\d+$/.test(raw.trim())) return `فشل إنشاء جلسة النموذج على هذا المتصفح (رمز ${raw.trim()}) — جرّب نموذجًا أصغر أو أعد التحميل`
  return raw.slice(0, 300) || 'خطأ غير معروف'
}

async function probeWebGPU() {
  try {
    if (!('gpu' in navigator)) return { ok: false, maxBufferSize: 0 }
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) return { ok: false, maxBufferSize: 0 }
    return { ok: true, maxBufferSize: Number(adapter.limits?.maxBufferSize || 0) }
  } catch {
    return { ok: false, maxBufferSize: 0 }
  }
}

let enginePromise = null

export function getPhoneEngine() {
  if (!enginePromise) enginePromise = createPhoneEngine()
  return enginePromise.then ? enginePromise : enginePromise
}

async function createPhoneEngine() {
  const tf = await loadTransformers()
  let generator = null
  let loadedRepo = null
  const engine = {
    async load(repo, onProgress) {
      if (generator && loadedRepo === repo) return { device: engine._device, dtype: engine._dtype }
      const gpuProbe = await probeWebGPU()
      let available = null
      try { available = await tf.ModelRegistry?.get_available_dtypes(repo) } catch { /* ignore */ }
      // WASM أولًا: فشل جلسة WebGPU قد يسمم محاولات لاحقة في نفس نسخة المكتبة (مثبت عمليًا في المتصفحات المدمجة).
      const attempts = [['wasm', 'uint8'], ['wasm', 'q8']]
      if (gpuProbe.ok) attempts.push(['webgpu', 'q4f16'], ['webgpu', 'q4'])
      const errors = []
      for (const [device, dtype] of attempts) {
        if (available && !available.includes(dtype)) continue
        try {
          const gen = await tf.pipeline('text-generation', repo, {
            device,
            dtype,
            progress_callback: (p) => { try { onProgress?.(p) } catch { /* ignore */ } },
          })
          if (generator && generator.dispose) { try { generator.dispose() } catch { /* ignore */ } }
          generator = gen
          loadedRepo = repo
          engine._device = device
          engine._dtype = dtype
          return { device, dtype }
        } catch (err) {
          errors.push(`${device}/${dtype}: ${friendlyError(err)}`)
        }
      }
      throw new Error(`تعذّر تحميل النموذج بعد محاولات متعددة — ${errors.join(' | ')}`)
    },
    async generate(messages, maxNewTokens, onToken) {
      if (!generator) throw new Error('النموذج غير محمّل بعد')
      const chunks = []
      const streamer = new tf.TextStreamer(generator.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (text) => { chunks.push(text); try { onToken?.(text) } catch { /* ignore */ } },
      })
      const out = await generator(messages, {
        max_new_tokens: Math.max(16, Math.min(512, Number(maxNewTokens) || 256)),
        do_sample: true,
        temperature: 0.7,
        top_p: 0.9,
        streamer,
      })
      const finalText = chunks.join('') || String(out?.[0]?.generated_text?.at(-1)?.content || '')
      return finalText
    },
    dispose() {
      try { generator?.dispose?.() } catch { /* ignore */ }
      generator = null
      loadedRepo = null
    },
    terminate() {
      engine.dispose()
      enginePromise = null
    },
    _device: '',
    _dtype: '',
  }
  return engine
}

export async function clearPhoneModelCache() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.includes('transformers')).map((k) => caches.delete(k)))
      return true
    }
  } catch { /* ignore */ }
  return false
}
