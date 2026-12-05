export const FOUNDRY_EMBEDDING_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
export const FOUNDRY_EMBEDDING_DIMENSIONS = 384
export const FOUNDRY_CHUNK_CHARS = 520
export const FOUNDRY_CHUNK_OVERLAP = 90

let extractorPromise = null

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline } = await import('@huggingface/transformers')
      return pipeline('feature-extraction', FOUNDRY_EMBEDDING_MODEL, { dtype: 'q8' })
    })().catch((error) => {
      extractorPromise = null
      throw error
    })
  }
  return extractorPromise
}

export function splitFoundryText(input) {
  const text = String(input || '').normalize('NFC').replace(/\s+/g, ' ').trim()
  if (!text) return []
  const chunks = []
  let start = 0

  while (start < text.length) {
    let end = Math.min(start + FOUNDRY_CHUNK_CHARS, text.length)
    if (end < text.length) {
      const searchFrom = start + Math.floor(FOUNDRY_CHUNK_CHARS * 0.58)
      const window = text.slice(searchFrom, end)
      const punctuation = [...window.matchAll(/[.!?؟۔،;:]\s/g)].map((match) => match.index + searchFrom + 1)
      const boundary = punctuation.length ? punctuation[punctuation.length - 1] : -1
      if (boundary > start) end = boundary
    }

    const content = text.slice(start, end).trim()
    if (content) chunks.push(content)
    if (end >= text.length) break
    start = Math.max(start + 1, end - FOUNDRY_CHUNK_OVERLAP)
  }
  return chunks
}

export async function embedFoundryText(input) {
  const text = String(input || '').trim()
  if (!text) throw new Error('لا يمكن إنشاء تضمين لنص فارغ.')
  const extractor = await getExtractor()
  const output = await extractor(text, { pooling: 'mean', normalize: true })
  const vector = Array.from(output?.data || [], Number)
  if (vector.length !== FOUNDRY_EMBEDDING_DIMENSIONS || vector.some((value) => !Number.isFinite(value))) {
    throw new Error(`أعاد نموذج التضمين متجهاً غير صالح؛ المتوقع ${FOUNDRY_EMBEDDING_DIMENSIONS} بُعداً.`)
  }
  return vector
}

export async function stableFoundrySourceId(source, sourceUrl, text) {
  const value = `${String(sourceUrl || source || 'source').trim()}\u0000${String(text || '').normalize('NFC').trim()}`
  const bytes = new TextEncoder().encode(value)
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
    return Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
  }

  let first = 0x811c9dc5
  let second = 0x9e3779b9
  for (const byte of bytes) {
    first = Math.imul(first ^ byte, 0x01000193)
    second = Math.imul(second ^ byte, 0x85ebca6b)
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`
}
