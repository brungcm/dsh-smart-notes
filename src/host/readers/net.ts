/**
 * Outbound HTTP for the readers (NFR-18): every request goes through safeFetch, which
 *  - accepts only http(s) URLs without credentials,
 *  - refuses loopback / private / link-local / ULA / multicast / reserved destinations after DNS resolution,
 *  - follows at most 5 redirects itself, re-checking every hop,
 *  - applies a per-request timeout and a byte cap.
 * The actual transport is deps.fetch (injected), so tests replay fixtures and audit destinations.
 * Residual risk: the transport resolves DNS again (rebinding window); acceptable for a local single-user tool.
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { SnError } from '../contracts.ts'
import { abortError, statusReason } from './errors.ts'
import { readerConfig } from './config.ts'

export type Lookup = (host: string) => Promise<string[]>
const defaultLookup: Lookup = async (h) => (await dnsLookup(h, { all: true, verbatim: true })).map((a) => a.address)
let lookupImpl: Lookup = defaultLookup
const dnsCache = new Map<string, { at: number; addrs: string[] }>()
/** Tests: replace DNS resolution (null restores the system resolver). */
export function setLookupForTests(fn: Lookup | null): void { lookupImpl = fn ?? defaultLookup; dnsCache.clear() }

function v4ToInt(ip: string): number { return ip.split('.').reduce((n, p) => (n * 256) + Number(p), 0) >>> 0 }
function inV4(ip: string, cidr: string): boolean {
  const [base, bits] = cidr.split('/'); const b = Number(bits)
  if (b === 0) return true
  const mask = (~0 << (32 - b)) >>> 0
  return (v4ToInt(ip) & mask) === (v4ToInt(base) & mask)
}
const V4_BLOCKED = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24',
  '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4']

function expandV6(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0]
  const m = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (m) { if (isIP(m[1]) !== 4) return null; const n = v4ToInt(m[1]); s = s.slice(0, -m[1].length) + (n >>> 16).toString(16) + ':' + (n & 0xffff).toString(16) }
  const parts = s.split('::')
  if (parts.length > 2) return null
  const h = parts[0] ? parts[0].split(':') : []
  const t = parts.length === 2 && parts[1] ? parts[1].split(':') : []
  const fill = parts.length === 2 ? 8 - h.length - t.length : 0
  if (fill < 0) return null
  const words = [...h, ...new Array(fill).fill('0'), ...t].map((x) => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN))
  return words.length === 8 && words.every((w) => Number.isFinite(w)) ? words : null
}

/** true for addresses the readers must never contact (NFR-18). */
export function isPrivateAddress(ip: string): boolean {
  const fam = isIP(ip)
  if (fam === 4) return V4_BLOCKED.some((c) => inV4(ip, c)) || ip === '255.255.255.255'
  if (fam !== 6) return true
  const w = expandV6(ip)
  if (!w) return true
  if (w.every((x) => x === 0)) return true                                   // ::
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return true        // ::1
  const v4 = (hi: number, lo: number) => `${hi >>> 8}.${hi & 255}.${lo >>> 8}.${lo & 255}`
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) return isPrivateAddress(v4(w[6], w[7]))   // ::ffff:a.b.c.d
  if (w.slice(0, 6).every((x) => x === 0)) return isPrivateAddress(v4(w[6], w[7]))                       // ::a.b.c.d
  if (w[0] === 0x64 && w[1] === 0xff9b) return isPrivateAddress(v4(w[6], w[7]))                          // NAT64
  if ((w[0] & 0xfe00) === 0xfc00) return true    // fc00::/7 ULA
  if ((w[0] & 0xffc0) === 0xfe80) return true    // fe80::/10 link-local
  if ((w[0] & 0xffc0) === 0xfec0) return true    // fec0::/10 site-local (deprecated)
  if ((w[0] & 0xff00) === 0xff00) return true    // multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return true  // documentation
  if (w[0] === 0x2002) return isPrivateAddress(v4(w[1], w[2]))  // 6to4
  return false
}

/** Validates scheme/credentials/host and that every resolved address is public. Throws SnError('forbidden'). */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  let u: URL
  try { u = new URL(String(raw)) } catch { throw new SnError('unsupported', 'invalid URL') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SnError('unsupported', 'only http(s) URLs are read')
  if (u.username || u.password) throw new SnError('forbidden', 'URLs with credentials are refused')
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) throw new SnError('forbidden', 'private address refused: ' + host)
  let addrs: string[]
  if (isIP(host)) addrs = [host]
  else {
    const hit = dnsCache.get(host)
    if (hit && Date.now() - hit.at < 60_000) addrs = hit.addrs
    else {
      try { addrs = await lookupImpl(host) } catch { throw new SnError('network', 'DNS lookup failed for ' + host) }
      if (dnsCache.size > 500) dnsCache.clear()
      dnsCache.set(host, { at: Date.now(), addrs })
    }
  }
  if (!addrs.length) throw new SnError('network', 'no address for ' + host)
  if (addrs.some(isPrivateAddress)) throw new SnError('forbidden', 'private address refused: ' + host)
  return u
}

export interface FetchOptions {
  signal: AbortSignal
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  ua?: string
  timeoutMs?: number
  maxBytes: number
  /** 'error' (default) throws SnError('too_large'); 'truncate' keeps the first maxBytes and sets truncated. */
  overflow?: 'error' | 'truncate'
  /** Statuses returned to the caller instead of throwing (e.g. [429]). */
  allowStatus?: number[]
}
export interface FetchResult {
  status: number; url: string; headers: Headers; contentType: string
  bytes: Uint8Array; truncated: boolean
  text(): string; json(): any
}
export interface OpenResult { res: Response; url: string; signal: AbortSignal; dispose(): void }

/** Opens a response after SSRF checks and redirects; the caller reads/cancels res.body and calls dispose(). */
export async function openSafe(fetchImpl: typeof fetch, url: string, o: Omit<FetchOptions, 'maxBytes'>): Promise<OpenResult> {
  if (o.signal.aborted) throw abortError(o.signal)
  const tctl = new AbortController()
  const timer = setTimeout(() => tctl.abort(new SnError('timeout')), o.timeoutMs ?? readerConfig.timeouts.request)
  ;(timer as any).unref?.()
  const signal = AbortSignal.any([o.signal, tctl.signal])
  const dispose = () => clearTimeout(timer)
  let current = url, method = o.method ?? 'GET', body = o.body
  try {
    for (let hop = 0; ; hop++) {
      const u = await assertPublicUrl(current)
      const headers: Record<string, string> = { 'user-agent': o.ua ?? 'Mozilla/5.0 (compatible; dsh-smart-notes/0.1)', 'accept-language': 'en-US,en;q=0.9', ...(o.headers ?? {}) }
      let res: Response
      try { res = await fetchImpl(u.toString(), { method, headers, body: method === 'POST' ? body : undefined, redirect: 'manual', signal }) }
      catch (e) { if (signal.aborted) throw abortError(signal); throw new SnError('network', (e as Error)?.message ?? 'network error') }
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        await res.body?.cancel().catch(() => {})
        if (hop >= 5) throw new SnError('network', 'too many redirects')
        current = new URL(res.headers.get('location')!, u).toString()
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) { method = 'GET'; body = undefined }
        continue
      }
      if (res.status >= 400 && !(o.allowStatus ?? []).includes(res.status)) {
        await res.body?.cancel().catch(() => {})
        throw new SnError(statusReason(res.status), `HTTP ${res.status} from ${u.hostname}`)
      }
      return { res, url: u.toString(), signal, dispose }
    }
  } catch (e) { dispose(); throw e }
}

/** Reads a body up to maxBytes. */
export async function readCapped(res: Response, maxBytes: number, overflow: 'error' | 'truncate', signal: AbortSignal): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const declared = Number(res.headers.get('content-length'))
  if (overflow === 'error' && Number.isFinite(declared) && declared > maxBytes) { await res.body?.cancel().catch(() => {}); throw new SnError('too_large') }
  if (!res.body) return { bytes: new Uint8Array(0), truncated: false }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0, truncated = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (total + value.byteLength > maxBytes) {
        if (overflow === 'error') { await reader.cancel().catch(() => {}); throw new SnError('too_large') }
        chunks.push(value.subarray(0, maxBytes - total)); total = maxBytes; truncated = true
        await reader.cancel().catch(() => {}); break
      }
      chunks.push(value); total += value.byteLength
    }
  } catch (e) {
    if (e instanceof SnError) throw e
    if (signal.aborted) throw abortError(signal)
    throw new SnError('network', (e as Error)?.message ?? 'read failed')
  }
  const bytes = new Uint8Array(total)
  let off = 0
  for (const c of chunks) { bytes.set(c, off); off += c.byteLength }
  return { bytes, truncated }
}

export function decodeBody(bytes: Uint8Array, contentType: string): string {
  let cs = /charset=["']?([\w-]+)/i.exec(contentType)?.[1]
  if (!cs && /html|xml/i.test(contentType)) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
    cs = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1]
  }
  try { return new TextDecoder(cs || 'utf-8').decode(bytes) } catch { return new TextDecoder('utf-8').decode(bytes) }
}

export async function safeFetch(fetchImpl: typeof fetch, url: string, o: FetchOptions): Promise<FetchResult> {
  const { res, url: finalUrl, signal, dispose } = await openSafe(fetchImpl, url, o)
  try {
    const { bytes, truncated } = await readCapped(res, o.maxBytes, o.overflow ?? 'error', signal)
    const contentType = res.headers.get('content-type') ?? ''
    let textCache: string | null = null
    return {
      status: res.status, url: finalUrl, headers: res.headers, contentType, bytes, truncated,
      text: () => (textCache ??= decodeBody(bytes, contentType)),
      json: () => { const t = textCache ?? (textCache = decodeBody(bytes, contentType)); if (!t.trim()) return null; try { return JSON.parse(t) } catch { throw new SnError('unsupported', 'invalid JSON from ' + new URL(finalUrl).hostname) } },
    }
  } finally { dispose() }
}