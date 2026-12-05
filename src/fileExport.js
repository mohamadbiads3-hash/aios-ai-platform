import { download } from './lib/download'

/** ينزّل ملفاً ثنائياً محلياً من دون رفعه إلى خادم. */
export async function saveBlobFile(blob, filename) {
  if (!(blob instanceof Blob)) throw new Error('الملف المطلوب تنزيله غير صالح.')
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return true
}

/** ينزّل النص مباشرةً من المتصفح؛ التصدير المحلي لا يتطلب تسجيل الدخول أو اتصالاً سحابياً. */
export async function saveTextFile(text, filename, mime = 'text/plain') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return true
}

/** يحفظ صورة مولّدة على الجهاز، ويعود إلى فتحها في تبويب عند تعذّر التنزيل. */
export async function saveGeneratedImage(url, filename = 'ai-image.png') {
  try {
    await download.saveFile(url, filename)
    return true
  } catch {
    try {
      const safe = String(url).startsWith('http') ? url : ''
      if (safe) window.open(safe, '_blank', 'noopener')
    } catch { /* ignore */ }
    return false
  }
}
