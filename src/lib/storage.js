import { Upload } from 'tus-js-client'
import { supabase, supabaseConfigured } from './supabaseClient'
import { auth } from './auth'

export const AIOS_FILE_BUCKET = 'aios-user-files'
export const AIOS_GAME_ASSET_BUCKET = 'aios-game-assets'
const RESUMABLE_THRESHOLD = 6 * 1024 * 1024
const TUS_CHUNK_BYTES = 6 * 1024 * 1024
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 7

function storageError(message, code = 'STORAGE_ERROR') {
  const error = new Error(message)
  error.code = code
  return error
}

function safeFilename(filename) {
  const cleaned = String(filename || 'file.bin')
    .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .replace(/^\.+$/, 'file')
    .trim()
  return cleaned.slice(0, 180) || 'file.bin'
}

async function currentUser() {
  await auth.ready()
  if (!supabaseConfigured || !supabase) throw storageError('التخزين السحابي غير مضبوط لهذا الموقع.', 'STORAGE_NOT_CONFIGURED')
  const user = auth.getCurrentUser()
  if (!user?.id) throw storageError('سجّل الدخول إلى حسابك قبل استخدام التخزين السحابي.', 'AUTH_REQUIRED')
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!session?.access_token) throw storageError('انتهت جلسة الدخول؛ سجّل الدخول مجدداً.', 'AUTH_REQUIRED')
  return { user, session }
}

function tusEndpoint() {
  const configuredUrl = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  try {
    const url = new URL(configuredUrl)
    if (url.hostname.endsWith('.supabase.co')) {
      url.hostname = url.hostname.replace(/\.supabase\.co$/i, '.storage.supabase.co')
      return `${url.origin}/storage/v1/upload/resumable`
    }
    return `${url.origin}/storage/v1/upload/resumable`
  } catch {
    throw storageError('عنوان Supabase غير صالح.', 'STORAGE_NOT_CONFIGURED')
  }
}

function uploadResumable(blob, bucket, path, contentType, session, options = {}) {
  const apikey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
  return new Promise((resolve, reject) => {
    const upload = new Upload(blob, {
      endpoint: tusEndpoint(),
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey,
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: TUS_CHUNK_BYTES,
      metadata: {
        bucketName: bucket,
        objectName: path,
        contentType,
        cacheControl: '3600',
      },
      onError(error) { reject(error) },
      onProgress(bytesUploaded, bytesTotal) {
        if (typeof options.onProgress === 'function') options.onProgress({ bytesUploaded, bytesTotal, percent: bytesTotal ? bytesUploaded / bytesTotal * 100 : 0 })
      },
      onSuccess() { resolve() },
    })
    upload.findPreviousUploads().then((previousUploads) => {
      if (previousUploads.length) upload.resumeFromPreviousUpload(previousUploads[0])
      upload.start()
    }).catch(reject)
  })
}

async function signedFile(path, expiresIn = SIGNED_URL_SECONDS, download = false) {
  await currentUser()
  const options = download ? { download } : undefined
  const { data, error: signError } = await supabase.storage.from(AIOS_FILE_BUCKET).createSignedUrl(path, expiresIn, options)
  if (signError) throw signError
  return data.signedUrl
}

export const storage = {
  /** Upload to this user's private bucket. Large files use resumable 6 MiB TUS chunks. */
  async upload(blob, filename = 'file.bin', options = {}) {
    if (filename && typeof filename === 'object') {
      options = filename
      filename = blob?.name || 'file.bin'
    }
    if (!(blob instanceof Blob)) throw storageError('يجب اختيار ملف صالح للرفع.', 'BAD_FILE')
    const { user, session } = await currentUser()
    const name = safeFilename(filename || blob.name)
    const path = `${user.id}/${crypto.randomUUID()}/${name}`
    const bucket = options.public === true ? AIOS_GAME_ASSET_BUCKET : AIOS_FILE_BUCKET
    const contentType = blob.type || options.contentType || 'application/octet-stream'

    if (blob.size > RESUMABLE_THRESHOLD) {
      await uploadResumable(blob, bucket, path, contentType, session, options)
    } else {
      const { error } = await supabase.storage.from(bucket).upload(path, blob, {
        cacheControl: '3600', contentType, upsert: false,
      })
      if (error) throw error
      if (typeof options.onProgress === 'function') options.onProgress({ bytesUploaded: blob.size, bytesTotal: blob.size, percent: 100 })
    }

    const url = bucket === AIOS_GAME_ASSET_BUCKET
      ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
      : await signedFile(path)
    return {
      url,
      bucket,
      path,
      filename: name,
      contentType,
      sizeBytes: blob.size,
      private: bucket !== AIOS_GAME_ASSET_BUCKET,
      expiresIn: SIGNED_URL_SECONDS,
    }
  },

  /** Fetch a CORS-enabled remote resource in the browser and store it privately. */
  async fromUrl(source, options = {}) {
    let remote
    try { remote = new URL(String(source || '')) } catch { throw storageError('رابط الملف غير صالح.', 'BAD_URL') }
    if (!['http:', 'https:'].includes(remote.protocol) || remote.username || remote.password) throw storageError('يُسمح فقط بروابط HTTP أو HTTPS العامة.', 'BAD_URL')
    const response = await fetch(remote.href, { mode: 'cors', signal: options.signal })
    if (!response.ok) throw storageError(`تعذّر تنزيل الملف من المصدر (${response.status}).`, 'REMOTE_FETCH_FAILED')
    const blob = await response.blob()
    const filename = options.filename || remote.pathname.split('/').filter(Boolean).pop() || 'remote-file.bin'
    return this.upload(blob, filename, options)
  },

  /** Create a fresh temporary URL for a private file reference. */
  async signedUrl(reference, options = {}) {
    const path = typeof reference === 'string' ? reference : reference?.path
    const bucket = reference?.bucket || AIOS_FILE_BUCKET
    if (!path || ![AIOS_FILE_BUCKET, AIOS_GAME_ASSET_BUCKET].includes(bucket)) throw storageError('مرجع الملف غير صالح.', 'BAD_FILE_REF')
    if (bucket === AIOS_GAME_ASSET_BUCKET) return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
    return signedFile(path, Number(options.expiresIn) || SIGNED_URL_SECONDS, options.download || false)
  },

  async remove(reference) {
    const bucket = reference?.bucket || AIOS_FILE_BUCKET
    const path = reference?.path
    if (!path || ![AIOS_FILE_BUCKET, AIOS_GAME_ASSET_BUCKET].includes(bucket)) throw storageError('مرجع الملف غير صالح.', 'BAD_FILE_REF')
    await currentUser()
    const { error } = await supabase.storage.from(bucket).remove([path])
    if (error) throw error
    return true
  },
}
