/* روابط مشاركة المحادثات: ضغط gzip + Base64URL داخل رابط واحد يفتح المحادثة عند المستلم. */

function base64UrlEncode(bytes) {
  let bin = ''
  bytes.forEach((b) => { bin += String.fromCharCode(b) })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlDecode(str) {
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

export async function encodeSharePayload(payload) {
  const json = JSON.stringify(payload)
  try {
    if (typeof CompressionStream !== 'undefined') {
      const bytes = new TextEncoder().encode(json)
      const cs = new CompressionStream('gzip')
      const writer = cs.writable.getWriter()
      writer.write(bytes)
      writer.close()
      const buf = new Uint8Array(await new Response(cs.readable).arrayBuffer())
      return `gz:${base64UrlEncode(buf)}`
    }
  } catch { /* fallback below */ }
  return `raw:${base64UrlEncode(new TextEncoder().encode(json))}`
}

export async function decodeSharePayload(str) {
  const s = String(str || '')
  if (s.startsWith('gz:')) {
    const bytes = base64UrlDecode(s.slice(3))
    const ds = new DecompressionStream('gzip')
    const writer = ds.writable.getWriter()
    const pending = new Response(ds.readable).arrayBuffer()
    await writer.write(bytes)
    await writer.close()
    const out = await pending
    return JSON.parse(new TextDecoder().decode(out))
  }
  if (s.startsWith('raw:')) return JSON.parse(new TextDecoder().decode(base64UrlDecode(s.slice(4))))
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(s)))
}
