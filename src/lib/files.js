import { supabase, supabaseConfigured } from './supabaseClient'
import { auth } from './auth'
import { AIOS_FILE_BUCKET } from './storage'

const PAGE_SIZE = 1000

async function userContext() {
  await auth.ready()
  if (!supabaseConfigured || !supabase) throw new Error('التخزين السحابي غير مضبوط لهذا الموقع.')
  const user = auth.getCurrentUser()
  if (!user?.id) throw new Error('سجّل الدخول إلى حسابك لعرض الملفات السحابية.')
  return user
}

async function listFolder(userId, prefix, output) {
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.storage.from(AIOS_FILE_BUCKET).list(prefix, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw error
    const entries = data || []
    for (const entry of entries) {
      if (!entry?.name || entry.name === '.emptyFolderPlaceholder') continue
      const path = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.id == null && !entry.metadata) {
        await listFolder(userId, path, output)
      } else {
        output.push({
          id: entry.id || path,
          filename: entry.name,
          contentType: entry.metadata?.mimetype || 'application/octet-stream',
          sizeBytes: Number(entry.metadata?.size) || 0,
          bucket: AIOS_FILE_BUCKET,
          path,
          createdAt: entry.created_at || null,
          updatedAt: entry.updated_at || null,
          ownerId: userId,
        })
      }
    }
    if (entries.length < PAGE_SIZE) break
  }
}

export const files = {
  /** List only the signed-in user's files. */
  async list(options = {}) {
    const user = await userContext()
    const found = []
    await listFolder(user.id, user.id, found)
    const filtered = options.mimePrefix
      ? found.filter((file) => String(file.contentType).startsWith(options.mimePrefix))
      : found
    return {
      files: filtered,
      totalBytes: filtered.reduce((sum, file) => sum + file.sizeBytes, 0),
      count: filtered.length,
    }
  },

  async totalSize() {
    const { totalBytes, count } = await this.list()
    return { bytes: totalBytes, count }
  },
}
