/* استوديو الفيديو الحقيقي: منشئ سير عمل Wan على ComfyUI + أنماط وقوالب.
 * الدوال نقية (تبني كائن الطلب) ليمكن اختبارها دون خادم. */

export const WAN_NEGATIVE = 'Overexposure, static, blurred details, subtitles, paintings, pictures, still, overall gray, worst quality, low quality, JPEG compression residue, ugly, mutilated, redundant fingers, poorly painted hands, poorly painted faces, deformed, disfigured, deformed limbs, fused fingers, cluttered background, three legs, a lot of people in the background, upside down, watermark, text'

export const WAN_MODEL = 'wan2.1_t2v_1.3B_bf16.safetensors'
export const WAN_TEXT_ENCODER = 'umt5_xxl_int8_convrot.safetensors'
export const WAN_VAE = 'wan_2.1_vae.safetensors'

export const WAN_STYLES = [
  { id: 'photo', label: 'واقعي سينمائي', suffix: 'photorealistic cinematic film, natural lighting, rich detail, smooth motion' },
  { id: 'anime', label: 'أنمي ياباني', suffix: 'vibrant Japanese anime style, cel shading, expressive characters, dynamic action, studio quality animation' },
  { id: 'ghibli', label: 'أسلوب جيبلي', suffix: 'hand-drawn Ghibli-inspired animation style, soft watercolor backgrounds, gentle warm lighting, whimsical detail' },
  { id: 'pixar', label: 'ثلاثي الأبعاد كرتوني', suffix: 'polished 3D Pixar-style animation, expressive characters, soft studio lighting, family movie quality' },
  { id: 'clay', label: 'صلصال/دمى', suffix: 'claymation stop-motion look, handmade clay characters, tactile miniature sets, charming imperfections' },
  { id: 'watercolor', label: 'ألوان مائية', suffix: 'dreamy watercolor painting animation, flowing pigment edges, soft washes of color, artistic' },
  { id: 'cyberpunk', label: 'سايبربانك نيون', suffix: 'cyberpunk neon city, rain reflections, glowing signs, futuristic cinematic mood' },
  { id: 'docu', label: 'وثائقي علمي', suffix: 'BBC-style nature documentary cinematography, macro detail, dramatic natural light, educational narration mood' },
  { id: 'kids', label: 'كرتون أطفال', suffix: 'bright cheerful kids cartoon, simple friendly characters, bold colors, gentle motion, very readable shapes' },
  { id: 'retro', label: 'أنمي تسعينات', suffix: '1990s retro anime aesthetic, film grain, nostalgic color palette, hand-drawn cel animation' },
  { id: 'paper', label: 'قصاصات ورقية', suffix: 'paper cutout stop-motion collage style, layered paper textures, crafty handmade world' },
  { id: 'pixel', label: 'بكسل آرت', suffix: 'detailed pixel art animation, retro game sprite style, limited vivid palette' },
  { id: 'whiteboard', label: 'سبورة بيضاء مرسومة', suffix: 'whiteboard hand-drawn explanation, marker sketches and diagrams drawn live on a white board, educational explainer style' },
  { id: 'anatomy', label: 'تشريح طبي متحرك', suffix: 'clean medical anatomy animation, labeled organ cutaways in style, soft clinical lighting, educational healthcare visualization' },
  { id: 'historical', label: 'إعادة بناء تاريخية', suffix: 'epic historical reconstruction, period-accurate costumes and sets, cinematic golden-hour light, reverent documentary mood' },
  { id: 'cinematic-edu', label: 'سينمائي تعليمي', suffix: 'cinematic educational film lighting, shallow depth of field, warm practical lights, polished explainer cinematography' },
]

export const WAN_TEMPLATES = [
  { id: 'water-cycle', label: 'دورة الماء', prompt: 'Ocean waves evaporate under the sun, steam rises from the sea, clouds form in the sky, rain falls over a green forest, water streams flow back to the ocean, full water cycle explained visually, droplets glowing in sunlight' },
  { id: 'solar-system', label: 'المجموعة الشمسية', prompt: 'Planets orbiting the sun in space, Earth rotating slowly, the moon circling Earth, stars twinkling in deep space, smooth orbital camera movement, educational astronomy visualization' },
  { id: 'plant-growth', label: 'نمو النبات', prompt: 'A tiny seed sprouts from soil, roots grow underground, a green stem rises toward sunlight, leaves unfold, a flower blooms, time-lapse plant growth, macro nature photography' },
  { id: 'heart', label: 'قلب الإنسان', prompt: 'A realistic human heart beating rhythmically in a dark medical scene, blood flowing through arteries cutaway view, glowing pulses traveling through vessels, educational anatomy animation' },
  { id: 'volcano', label: 'ثوران البركان', prompt: 'A volcano erupting, lava fountains and ash clouds rising, glowing lava rivers flowing down the mountainside, dramatic documentary footage, sparks and smoke in the air' },
  { id: 'anime-run', label: 'أنمي: فتاة تركض', prompt: 'A cheerful anime schoolgirl with a backpack runs happily through a cherry blossom park, pink petals swirling in the wind around her, tracking camera follows her from the side, joyful dynamic motion' },
  { id: 'astronaut', label: 'رائد فضاء', prompt: 'An astronaut floating in space toward a bright space station, Earth blue and glowing below, stars everywhere, slow majestic drifting motion, cinematic sci-fi' },
  { id: 'old-market', label: 'سوق عربي قديم', prompt: 'A bustling old Arab souk alley at golden hour, merchants, colorful fabrics and spices, people walking and bargaining, warm lanterns glowing, lively cinematic street scene' },
  { id: 'cat-play', label: 'قطة تلعب', prompt: 'A cute orange kitten playing with a ball of yarn in a cozy sunlit room, batting the yarn, tail wagging, playful pounce, warm window light, adorable pet video' },
  { id: 'future-city', label: 'مدينة مستقبلية', prompt: 'A futuristic city at dusk with flying vehicles, holographic billboards, people walking on glowing streets, rain reflections on the pavement, sweeping aerial camera flight' },
  { id: 'ocean-deep', label: 'أعماق المحيط', prompt: 'Deep ocean exploration, a scuba diver swimming among coral reefs and turtles, sun rays piercing blue water, schools of fish swirling around, serene underwater cinematography' },
  { id: 'geometry', label: 'أشكال هندسية', prompt: 'Colorful 3D geometric shapes rotating and assembling in space, triangles forming pyramids, circles becoming spheres, clean educational math animation on a dark background, smooth transformations' },
  { id: 'experiment', label: 'تجربة علمية', prompt: 'A science experiment in a bright school laboratory: a student in safety goggles mixes liquids in beakers, bubbles and gentle vapor rise, thermometer readings change, step-by-step educational demonstration, clean bench and clear glassware' },
  { id: 'history-scene', label: 'مشهد تاريخي', prompt: 'Ancient civilization scene at golden hour: scholars writing on scrolls in a grand library courtyard, people in period clothing walking between stone arches, dust motes in warm light shafts, epic historical reconstruction' },
  { id: 'book-summary', label: 'كتاب في دقيقة', prompt: 'A fast-paced visual book summary: key scenes from a classic novel flowing one after another, characters evolving with the story, warm cinematic transitions, chapter-like progression from beginning to a satisfying final scene' },
  { id: 'english-lesson', label: 'درس إنجليزية', prompt: 'A friendly English teacher in a bright modern classroom pointing at a whiteboard with simple drawings, students raising hands eagerly, speech-friendly educational scene, cheerful natural light' },
  { id: 'earth-rotation', label: 'دوران الأرض', prompt: 'Planet Earth rotating in space with day and night terminator line moving across continents, sun rays hitting one hemisphere, clouds drifting, majestic educational astronomy visualization' },
]

export const WAN_RESOLUTIONS = {
  '832x480': { width: 832, height: 480, label: 'أفقي 832×480 (موصى به)' },
  '480x832': { width: 480, height: 832, label: 'عمودي 480×832' },
  '640x640': { width: 640, height: 640, label: 'مربع 640×640' },
  '704x512': { width: 704, height: 512, label: 'أفقي خفيف 704×512 (أسرع)' },
}

export function composeWanPrompt(prompt, styleId) {
  const base = String(prompt || '').trim()
  const style = WAN_STYLES.find((s) => s.id === styleId)
  if (!base) return style ? style.suffix : ''
  return style && style.id !== 'photo' ? `${base}, ${style.suffix}` : (style ? `${base}, ${style.suffix}` : base)
}

export function buildWanWorkflow({
  prompt = '',
  negative = WAN_NEGATIVE,
  width = 832,
  height = 480,
  frames = 81,
  fps = 24,
  steps = 25,
  cfg = 6,
  seed = 42,
  startImageName = null,
  filenamePrefix = 'aios/wan-video',
} = {}) {
  const workflow = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: WAN_MODEL, weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: WAN_TEXT_ENCODER, type: 'wan' } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: String(prompt || ''), clip: ['2', 0] } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: String(negative || WAN_NEGATIVE), clip: ['2', 0] } },
    '7': { class_type: 'VAELoader', inputs: { vae_name: WAN_VAE } },
    '10': { class_type: 'KSampler', inputs: { model: ['1', 0], seed: Math.trunc(Number(seed) || 0), steps: Math.max(1, Math.min(60, Math.trunc(Number(steps) || 25))), cfg: Number(cfg) || 6, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1 } },
    '11': { class_type: 'VAEDecode', inputs: { samples: ['10', 0], vae: ['7', 0] } },
    '12': { class_type: 'SaveWEBM', inputs: { images: ['11', 0], filename_prefix: String(filenamePrefix || 'aios/wan-video'), codec: 'vp9', fps: Number(fps) || 24, crf: 32 } },
  }
  const length = Math.max(5, Math.trunc(Number(frames) || 81))
  if (startImageName) {
    workflow['5'] = { class_type: 'LoadImage', inputs: { image: String(startImageName) } }
    workflow['6'] = {
      class_type: 'WanImageToVideo',
      inputs: {
        positive: ['3', 0], negative: ['4', 0], vae: ['7', 0],
        width: Math.trunc(Number(width) || 832), height: Math.trunc(Number(height) || 480),
        length, batch_size: 1, start_image: ['5', 0],
      },
    }
    workflow['10'].inputs.positive = ['6', 0]
    workflow['10'].inputs.negative = ['6', 1]
    workflow['10'].inputs.latent_image = ['6', 2]
  } else {
    workflow['5'] = { class_type: 'EmptyHunyuanLatentVideo', inputs: { width: Math.trunc(Number(width) || 832), height: Math.trunc(Number(height) || 480), length, batch_size: 1 } }
    workflow['10'].inputs.positive = ['3', 0]
    workflow['10'].inputs.negative = ['4', 0]
    workflow['10'].inputs.latent_image = ['5', 0]
  }
  return workflow
}

export function findVideoOutput(historyEntry) {
  const outputs = historyEntry?.outputs || {}
  for (const [nodeId, out] of Object.entries(outputs)) {
    const files = [...(out.gifs || []), ...(out.videos || []), ...(out.files || []), ...(out.images || [])]
    for (const f of files) {
      const name = f.filename || ''
      if (/\.(webm|mp4|mov|mkv)$/i.test(name)) return { nodeId, filename: name, subfolder: f.subfolder || '', type: f.type || 'output' }
    }
  }
  return null
}

export const LONG_BEATS = [
  'wide establishing opening shot, slow push-in',
  'camera tracks alongside the subject',
  'close-up detail shot with gentle orbiting movement',
  'low angle shot looking up, dramatic flowing motion',
  'side tracking shot following the action smoothly',
  'high angle revealing shot showing the whole scene',
  'slow push-in toward the main subject',
  'dynamic sweeping camera movement through the scene',
  'intimate close-up with soft continuous motion',
  'pull-back shot revealing the wider world',
  'energetic tracking shot, fast flowing motion',
  'final hero shot, satisfying conclusion',
]

export function planLongVideo({ durationSec = 60, frames = 81, fps = 16 } = {}) {
  const segFrames = Math.max(17, Math.trunc(Number(frames) || 81))
  const segFps = Math.max(8, Number(fps) || 16)
  const segSec = Math.round((segFrames / segFps) * 10) / 10
  const wanted = Math.max(1, Math.min(240, Number(durationSec) || 60))
  const segCount = Math.max(1, Math.ceil(wanted / segSec))
  return { segFrames, segFps, segSec, segCount, totalSec: Math.round(segCount * segSec * 10) / 10 }
}

export const LONG_PROFILES = {
  fast: { id: 'fast', label: 'سريع (512×288، 12 خطوة)', width: 512, height: 288, frames: 49, fps: 16, steps: 12, cfg: 5, estMinPerSeg: 1.2 },
  balanced: { id: 'balanced', label: 'متوازن (704×512، 20 خطوة)', width: 704, height: 512, frames: 81, fps: 16, steps: 20, cfg: 6, estMinPerSeg: 10 },
  quality: { id: 'quality', label: 'جودة (832×480، 25 خطوة)', width: 832, height: 480, frames: 81, fps: 24, steps: 25, cfg: 6, estMinPerSeg: 12 },
}

export function buildLongScenes(basePrompt, count, styleId) {
  const base = String(basePrompt || '').trim()
  const n = Math.max(1, Math.min(40, Math.trunc(Number(count) || 1)))
  const style = WAN_STYLES.find((s) => s.id === styleId)
  return Array.from({ length: n }, (_, i) => {
    const beat = LONG_BEATS[i % LONG_BEATS.length]
    const core = base || 'a continuously flowing cinematic scene'
    const text = `${core}, ${beat}, continuous seamless motion, part ${i + 1} of ${n}${style ? `, ${style.suffix}` : ''}`
    return { index: i, prompt: text, beat }
  })
}

export function wanViewUrl(base, file) {
  if (!file) return ''
  const root = String(base || '').replace(/\/+$/, '')
  const params = new URLSearchParams({ filename: file.filename, type: file.type || 'output' })
  if (file.subfolder) params.set('subfolder', file.subfolder)
  return `${root}/view?${params.toString()}`
}
