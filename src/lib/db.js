import { auth } from './auth'
import { supabase, supabaseConfigured } from './supabaseClient'

const TABLE = 'app_records'
const LOCAL_KEY = 'aios_original_local_records_v1'
const MAX_ROWS = 20000
const PAGE_SIZE = 1000
const localListeners = new Map()
let memoryStore = null
let subSequence = 0

function uuid() {
  try { return crypto.randomUUID() } catch { return `r_${Date.now()}_${Math.random().toString(16).slice(2)}` }
}

function readLocalStore() {
  if (memoryStore) return memoryStore
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    memoryStore = raw ? JSON.parse(raw) : {}
  } catch { memoryStore = {} }
  if (!memoryStore || typeof memoryStore !== 'object' || Array.isArray(memoryStore)) memoryStore = {}
  return memoryStore
}

function writeLocalStore(data) {
  memoryStore = data
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(data)) } catch (error) {
    const full = new Error('تعذّر الحفظ المحلي: مساحة تخزين المتصفح ممتلئة أو غير متاحة.')
    full.code = 'LOCAL_STORAGE_FULL'
    throw full
  }
}

function notifyLocal(collection, event, record, previous = null) {
  for (const entry of localListeners.get(collection) || []) {
    try { entry({ eventType: event, new: record, old: previous }) } catch { /* listener isolation */ }
  }
}

function collectionName(value, shared = false) {
  const raw = String(value || '').trim()
  if (!raw || raw.length > 120) throw new Error('اسم المجموعة غير صالح.')
  return shared ? `@shared:${raw}` : raw
}

function mapRow(row) {
  if (!row) return null
  const data = row.data && typeof row.data === 'object' ? row.data : {}
  return {
    ...data,
    id: row.record_id,
    createdAt: data.createdAt || row.created_at,
    updatedAt: data.updatedAt || row.updated_at,
  }
}

function cleanData(data, id, createdAt, updatedAt) {
  const value = data && typeof data === 'object' && !Array.isArray(data) ? { ...data } : {}
  delete value.owner_id
  if (id !== undefined && id !== null) delete value.id
  value.createdAt = value.createdAt || createdAt
  value.updatedAt = updatedAt
  return value
}

async function context() {
  await auth.ready()
  const user = auth.getCurrentUser()
  return supabaseConfigured && supabase && user?.id
    ? { mode: 'cloud', ownerId: user.id }
    : { mode: 'local', ownerId: null }
}

function localRows(collection) {
  const list = readLocalStore()[collection]
  return list && typeof list === 'object' ? list : {}
}

async function cloudRows(collection) {
  const ctx = await context()
  if (ctx.mode !== 'cloud') return Object.values(localRows(collection))
  const out = []
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const { data, error } = await supabase.from(TABLE).select('record_id,data,created_at,updated_at')
      .eq('collection', collection).order('updated_at', { ascending: true }).range(offset, offset + PAGE_SIZE - 1)
    if (error) throw error
    const page = data || []
    out.push(...page.map(mapRow))
    if (page.length < PAGE_SIZE) return out
  }
  throw new Error(`المجموعة ${collection} تتجاوز الحد الآمن للقراءة (${MAX_ROWS} سجل).`)
}

function getPath(object, path) {
  return String(path || '').split('.').filter(Boolean).reduce((value, key) => value == null ? undefined : value[key], object)
}

function compareFilter(actual, expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected) || !Object.keys(expected).some((key) => ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'between'].includes(key))) {
    return actual === expected
  }
  return Object.entries(expected).every(([operator, value]) => {
    if (operator === 'eq') return actual === value
    if (operator === 'ne') return actual !== value
    if (operator === 'gt') return actual > value
    if (operator === 'gte') return actual >= value
    if (operator === 'lt') return actual < value
    if (operator === 'lte') return actual <= value
    if (operator === 'in') return Array.isArray(value) && value.includes(actual)
    if (operator === 'between') return Array.isArray(value) && actual >= value[0] && actual <= value[1]
    return false
  })
}

function filterRows(rows, filters = {}) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return rows
  return rows.filter((row) => Object.entries(filters).every(([field, expected]) => compareFilter(getPath(row, field), expected)))
}

function sortRows(rows, order) {
  if (!order) return rows
  const terms = Array.isArray(order) ? order : [order]
  return rows.slice().sort((a, b) => {
    for (const term of terms) {
      const field = String(term || '')
      const desc = field.startsWith('-')
      const key = desc ? field.slice(1) : field
      const av = getPath(a, key)
      const bv = getPath(b, key)
      if (av === bv) continue
      const result = av == null ? -1 : bv == null ? 1 : av < bv ? -1 : 1
      return desc ? -result : result
    }
    return 0
  })
}

function normalizeRead(filters, options) {
  if (filters && typeof filters === 'object' && !Array.isArray(filters) && Object.prototype.hasOwnProperty.call(filters, 'filters') && options === undefined) {
    return { filters: filters.filters || {}, options: filters }
  }
  return { filters: filters || {}, options: options || {} }
}

async function getOne(collection, id) {
  const ctx = await context()
  if (ctx.mode === 'local') return localRows(collection)[String(id)] || null
  const { data, error } = await supabase.from(TABLE).select('record_id,data,created_at,updated_at')
    .eq('collection', collection).eq('record_id', String(id)).maybeSingle()
  if (error) throw error
  return mapRow(data)
}

async function saveOne(collection, data, id, mode = 'upsert', options = {}) {
  if (!id) throw new Error('يجب تحديد معرّف السجل للحفظ.')
  const ctx = await context()
  const key = String(id)
  const existing = await getOne(collection, key)
  if (mode === 'insert' && existing) {
    const error = new Error(`السجل ${key} موجود مسبقاً في ${collection}.`)
    error.code = 'DUPLICATE_RECORD'
    throw error
  }
  if (mode === 'update' && !existing) return null
  const now = new Date().toISOString()
  const createdAt = existing?.createdAt || data?.createdAt || now
  const updatedAt = data?.updatedAt || now
  const merged = mode === 'update' ? { ...existing, ...(data || {}) } : { ...(data || {}) }
  const record = { ...merged, id: key, createdAt, updatedAt }
  const stored = cleanData(record, key, createdAt, updatedAt)
  if (options.expiresAt) stored.expiresAt = options.expiresAt

  if (ctx.mode === 'local') {
    const all = { ...readLocalStore() }
    all[collection] = { ...localRows(collection), [key]: record }
    writeLocalStore(all)
    notifyLocal(collection, existing ? 'UPDATE' : 'INSERT', record, existing)
    return record
  }

  const row = {
    owner_id: ctx.ownerId,
    collection,
    record_id: key,
    data: stored,
    created_at: createdAt,
    updated_at: updatedAt,
    expires_at: options.expiresAt || null,
  }
  const { data: saved, error } = await supabase.from(TABLE).upsert(row, { onConflict: 'owner_id,collection,record_id' })
    .select('record_id,data,created_at,updated_at').single()
  if (error) throw error
  return mapRow(saved)
}

async function removeOne(collection, id) {
  const ctx = await context()
  const existing = await getOne(collection, id)
  if (!existing) return false
  if (ctx.mode === 'local') {
    const all = { ...readLocalStore() }
    const records = { ...localRows(collection) }
    delete records[String(id)]
    all[collection] = records
    writeLocalStore(all)
    notifyLocal(collection, 'DELETE', null, existing)
    return true
  }
  const { data, error } = await supabase.from(TABLE).delete().eq('collection', collection).eq('record_id', String(id)).select('record_id')
  if (error) throw error
  if (data?.length) notifyLocal(collection, 'DELETE', null, existing)
  return Boolean(data?.length)
}

function assertNoExpect(method, options) {
  if (options && typeof options === 'object' && Object.prototype.hasOwnProperty.call(options, 'expect')) {
    throw new Error(`db.${method}: شروط الكتابة المتزامنة لم تُنقل إلى مخطط Supabase الحالي.`)
  }
}

function errorUnsupported(method) {
  const error = new Error(`db.${method} غير متاح في مخزن الملكية الشخصية الحالي.`)
  error.code = 'NOT_SUPPORTED'
  return error
}

function localDataSummary() {
  const store = readLocalStore()
  return Object.entries(store).flatMap(([collection, rows]) => Object.values(rows || {}).map((record) => ({ collection, record })))
}

export const db = {
  async insert(table, data, id, options) {
    if (id && typeof id === 'object') { options = id; id = undefined }
    const recordId = String(id || data?.id || uuid())
    return saveOne(collectionName(table), data, recordId, 'insert', options || {})
  },
  async insertMany(table, rows, options = {}) {
    if (!Array.isArray(rows)) throw new Error('insertMany يحتاج مصفوفة سجلات.')
    if (rows.length > 500) throw new Error('الحد الأقصى لدفعة واحدة هو 500 سجل.')
    const collection = collectionName(table)
    const out = []
    for (const row of rows) {
      const id = options.idField ? row?.[options.idField] : row?.id || uuid()
      out.push(await saveOne(collection, row, String(id), 'insert', options))
    }
    return out
  },
  async select(table, filters = {}, options) {
    const shaped = normalizeRead(filters, options)
    const rows = filterRows(await cloudRows(collectionName(table)), shaped.filters)
    const sorted = sortRows(rows, shaped.options.order)
    const offset = Math.max(0, Number(shaped.options.offset) || 0)
    const limit = Math.max(1, Math.min(1000, Number(shaped.options.limit) || 100))
    return sorted.slice(offset, offset + limit)
  },
  async get(table, id) { return getOne(collectionName(table), id) },
  async update(table, id, data, options) {
    assertNoExpect('update', options)
    return saveOne(collectionName(table), data, id, 'update')
  },
  async delete(table, id, options) {
    assertNoExpect('delete', options)
    return removeOne(collectionName(table), id)
  },
  async upsert(table, data, id, options) {
    if (id && typeof id === 'object') { options = id; id = data?.id }
    return saveOne(collectionName(table), data, String(id || data?.id || ''), 'upsert', options || {})
  },
  async selectAll(table, filters = {}, options = {}) {
    const shaped = normalizeRead(filters, options)
    const rows = filterRows(await cloudRows(collectionName(table)), shaped.filters)
    return sortRows(rows, shaped.options.order).slice(0, Math.min(MAX_ROWS, Number(shaped.options.max) || MAX_ROWS))
  },
  async insertShared(table, data, id, options) {
    if (id && typeof id === 'object') { options = id; id = undefined }
    return saveOne(collectionName(table, true), data, String(id || data?.id || uuid()), 'insert', options || {})
  },
  async insertManyShared(table, rows, options = {}) {
    if (!Array.isArray(rows) || rows.length > 500) throw new Error('insertManyShared يحتاج حتى 500 سجل.')
    const collection = collectionName(table, true)
    const out = []
    for (const row of rows) out.push(await saveOne(collection, row, String(options.idField ? row?.[options.idField] : row?.id || uuid()), 'insert', options))
    return out
  },
  async selectShared(table, filters = {}, options) {
    const shaped = normalizeRead(filters, options)
    const rows = filterRows(await cloudRows(collectionName(table, true)), shaped.filters)
    const sorted = sortRows(rows, shaped.options.order)
    const offset = Math.max(0, Number(shaped.options.offset) || 0)
    return sorted.slice(offset, offset + Math.min(1000, Number(shaped.options.limit) || 100))
  },
  async selectAllShared(table, filters = {}, options = {}) {
    const shaped = normalizeRead(filters, options)
    const rows = filterRows(await cloudRows(collectionName(table, true)), shaped.filters)
    return sortRows(rows, shaped.options.order).slice(0, Math.min(MAX_ROWS, Number(shaped.options.max) || MAX_ROWS))
  },
  async getShared(table, id) { return getOne(collectionName(table, true), id) },
  async updateShared(table, id, data, groupIdOrOptions, options) {
    assertNoExpect('updateShared', (typeof groupIdOrOptions === 'object' ? groupIdOrOptions : options))
    return saveOne(collectionName(table, true), data, id, 'update')
  },
  async deleteShared(table, id, groupIdOrOptions, options) {
    assertNoExpect('deleteShared', (typeof groupIdOrOptions === 'object' ? groupIdOrOptions : options))
    return removeOne(collectionName(table, true), id)
  },
  async upsertShared(table, data, id) { return saveOne(collectionName(table, true), data, id || data?.id, 'upsert') },
  async history() { const result = []; result.next = null; return result },
  async batch() { throw errorUnsupported('batch (atomic writes)') },
  async setSecret() { throw errorUnsupported('setSecret; لا تُخزّن كلمات المرور أو الأسرار كنص مكشوف') },
  async checkSecret() { throw errorUnsupported('checkSecret') },
  async readSecret() { throw errorUnsupported('readSecret; لا تُخزّن الأسرار كنص مكشوف') },
  async clearSecret() { throw errorUnsupported('clearSecret') },
  async count(table, filters = {}) { return filterRows(await cloudRows(collectionName(table)), filters).length },
  async countShared(table, filters = {}) { return filterRows(await cloudRows(collectionName(table, true)), filters).length },
  async sum(table, field, filters = {}) { return filterRows(await cloudRows(collectionName(table)), filters).reduce((n, row) => n + (Number(getPath(row, field)) || 0), 0) },
  async sumShared(table, field, filters = {}) { return filterRows(await cloudRows(collectionName(table, true)), filters).reduce((n, row) => n + (Number(getPath(row, field)) || 0), 0) },
  async avg(table, field, filters = {}) { const rows = filterRows(await cloudRows(collectionName(table)), filters); return rows.length ? rows.reduce((n, row) => n + (Number(getPath(row, field)) || 0), 0) / rows.length : 0 },
  async avgShared(table, field, filters = {}) { const rows = filterRows(await cloudRows(collectionName(table, true)), filters); return rows.length ? rows.reduce((n, row) => n + (Number(getPath(row, field)) || 0), 0) / rows.length : 0 },
  async groupBy(table, groupField, options = {}) { return groupRows(await cloudRows(collectionName(table)), groupField, options) },
  async groupByShared(table, groupField, options = {}) { return groupRows(await cloudRows(collectionName(table, true)), groupField, options) },
  async search(table, query, options = {}) { return searchRows(await cloudRows(collectionName(table)), query, options) },
  async searchShared(table, query, options = {}) { return searchRows(await cloudRows(collectionName(table, true)), query, options) },
  async increment(table, id, field, by = 1) { return incrementRecord(collectionName(table), id, field, by) },
  async incrementShared(table, id, field, by = 1) { return incrementRecord(collectionName(table, true), id, field, by) },
  async migrateSharedToGroup() { throw errorUnsupported('migrateSharedToGroup; مشاركة المجموعات تحتاج سياسات/جداول عضوية مستقلة') },
  hasLocalData() { return localDataSummary().length > 0 },
  async importLocalToCloud() {
    await auth.ready()
    if (!supabaseConfigured || !supabase || !auth.getCurrentUser()?.id) throw new Error('سجّل الدخول إلى حساب Supabase أولاً لاستيراد بيانات هذا الجهاز.')
    const records = localDataSummary()
    let imported = 0
    let keptRemote = 0
    for (const { collection, record } of records) {
      const remote = await getOne(collection, record.id)
      if (!remote || (Date.parse(record.updatedAt || record.createdAt || 0) >= Date.parse(remote.updatedAt || remote.createdAt || 0))) {
        await saveOne(collection, record, record.id, 'upsert')
        imported += 1
      } else keptRemote += 1
    }
    return { imported, keptRemote, total: records.length }
  },
  subscribe(table, callback) { return subscribeCollection(collectionName(table), callback) },
  subscribeShared(table, callback) { return subscribeCollection(collectionName(table, true), callback) },
}

function groupRows(rows, groupField, options = {}) {
  const filters = options.filters || {}
  const selected = filterRows(rows, filters)
  const fields = Array.isArray(groupField) ? groupField : [groupField]
  const groups = new Map()
  for (const row of selected) {
    const values = fields.map((field) => typeof field === 'object' ? getPath(row, field.day || field.week || field.month) : getPath(row, field))
    const key = JSON.stringify(values)
    if (!groups.has(key)) groups.set(key, { key: Array.isArray(groupField) ? values : values[0], count: 0, values: [] })
    const group = groups.get(key)
    group.count += 1
    const amount = options.field ? Number(getPath(row, options.field)) : NaN
    if (Number.isFinite(amount)) group.values.push(amount)
  }
  let out = [...groups.values()].map((group) => {
    let value
    if (options.agg === 'sum') value = group.values.reduce((a, b) => a + b, 0)
    else if (options.agg === 'avg') value = group.values.length ? group.values.reduce((a, b) => a + b, 0) / group.values.length : 0
    else if (options.agg === 'min') value = group.values.length ? Math.min(...group.values) : null
    else if (options.agg === 'max') value = group.values.length ? Math.max(...group.values) : null
    return { key: group.key, count: group.count, ...(value === undefined ? {} : { value }) }
  })
  const order = options.order || '-count'
  out = sortRows(out, order === 'key' ? 'key' : order === '-key' ? '-key' : order)
  const offset = Math.max(0, Number(options.offset) || 0)
  const limit = Math.max(1, Math.min(MAX_ROWS, Number(options.limit) || 100))
  out = out.slice(offset, offset + limit)
  out.next = offset + out.length < groups.size ? offset + out.length : null
  return out
}

function searchRows(rows, query, options = {}) {
  const q = String(query || '').toLocaleLowerCase()
  if (!q) return []
  const candidates = filterRows(rows, options.filters || {}).filter((row) => {
    const values = Array.isArray(options.fields) && options.fields.length
      ? options.fields.map((field) => getPath(row, field))
      : Object.values(row)
    return values.some((value) => String(value == null ? '' : value).toLocaleLowerCase().includes(q))
  })
  const sorted = sortRows(candidates, options.order)
  const offset = Math.max(0, Number(options.offset) || 0)
  return sorted.slice(offset, offset + Math.min(1000, Number(options.limit) || 100))
}

async function incrementRecord(collection, id, field, by) {
  const record = await getOne(collection, id)
  if (!record) return null
  const next = { ...record }
  const old = Number(getPath(record, field)) || 0
  const parts = String(field).split('.').filter(Boolean)
  let cursor = next
  for (const part of parts.slice(0, -1)) cursor = cursor[part] && typeof cursor[part] === 'object' ? { ...cursor[part] } : (cursor[part] = {})
  cursor[parts[parts.length - 1]] = old + (Number(by) || 0)
  return saveOne(collection, next, id, 'upsert')
}

function subscribeCollection(collection, callback) {
  let stopped = false
  let channel = null
  const ctxPromise = context().then((ctx) => {
    if (stopped) return
    if (ctx.mode === 'local') {
      const set = localListeners.get(collection) || new Set()
      set.add(callback)
      localListeners.set(collection, set)
      return
    }
    channel = supabase.channel(`aios-records-${++subSequence}-${ctx.ownerId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: `owner_id=eq.${ctx.ownerId}` }, (payload) => {
        const row = payload.new?.collection === collection ? payload.new : payload.old?.collection === collection ? payload.old : null
        if (!row || stopped) return
        try { callback({ eventType: payload.eventType, new: mapRow(payload.new), old: mapRow(payload.old) }) } catch { /* isolate listeners */ }
      })
      .subscribe()
  }).catch((error) => console.warn('[db] realtime subscription failed', error?.message || error))
  const unsubscribe = () => {
    stopped = true
    const set = localListeners.get(collection)
    set?.delete(callback)
    if (set && !set.size) localListeners.delete(collection)
    if (channel) { try { void supabase.removeChannel(channel) } catch { /* ignored */ } }
    void ctxPromise
  }
  unsubscribe.unsubscribe = unsubscribe
  return unsubscribe
}
