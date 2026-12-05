import initWasm, { Compression, Table, WriterPropertiesBuilder, writeParquet } from 'parquet-wasm/esm'
import { tableFromArrays, tableToIPC } from 'apache-arrow'

let wasmReady

/** يحوّل سجلات المختبر إلى Parquet داخل المتصفح؛ لا تُرفع البيانات إلى خدمة خارجية. */
export async function datasetToParquet(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('لا توجد سجلات لتصديرها بصيغة Parquet.')
  if (!wasmReady) wasmReady = initWasm().catch((error) => { wasmReady = null; throw error })
  await wasmReady

  const table = tableFromArrays({
    id: rows.map((row) => String(row.id || '')),
    text: rows.map((row) => String(row.text || '')),
    prompt: rows.map((row) => String(row.prompt || '')),
    completion: rows.map((row) => String(row.completion || '')),
    source: rows.map((row) => String(row.source || '')),
    kind: rows.map((row) => String(row.kind || (row.prompt && row.completion ? 'distillation' : 'text'))),
    added_at: rows.map((row) => String(row.addedAt || '')),
  })
  const wasmTable = Table.fromIPCStream(tableToIPC(table, 'stream'))
  const writerProperties = new WriterPropertiesBuilder().setCompression(Compression.ZSTD).build()
  return writeParquet(wasmTable, writerProperties)
}
