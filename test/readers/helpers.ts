/** Test helpers for the readers: fixture replay through an injected fetch (no network), fake DNS, fake tools. */
import { readFileSync, mkdtempSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ReaderDeps, Transcriber } from '../../src/host/contracts.ts'
import type { Segment } from '../../src/shared/types.ts'
import { setLookupForTests } from '../../src/host/readers/net.ts'

export const FIX = fileURLToPath(new URL('../fixtures/', import.meta.url))
export const fx = (p: string) => readFileSync(join(FIX, p), 'utf8')
export const fxJson = (p: string) => JSON.parse(fx(p))
export const fxBytes = (p: string) => new Uint8Array(readFileSync(join(FIX, p)))

export const FAKE_YTDLP = fileURLToPath(new URL('./fake-yt-dlp.mjs', import.meta.url))
export const FAKE_FFMPEG = fileURLToPath(new URL('./fake-ffmpeg.mjs', import.meta.url))
try { chmodSync(FAKE_YTDLP, 0o755); chmodSync(FAKE_FFMPEG, 0o755) } catch { /* ignore */ }

/** Every hostname resolves to a public documentation-free address, except *.private.test (10.0.0.7). */
export function installFakeDns(): void {
  setLookupForTests(async (h) => (h.endsWith('.private.test') ? ['10.0.0.7'] : h.endsWith('.v6private.test') ? ['fd00::5'] : ['93.184.216.34']))
}

export type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>
export interface Route { method?: string; host?: string; path?: string | RegExp; when?: (url: URL, init: RequestInit) => boolean; reply: Handler }
export interface FakeFetch { (input: any, init?: any): Promise<Response>; calls: { url: string; method: string; headers: Record<string, string>; body: string | null }[] }

export function fakeFetch(routes: Route[]): FakeFetch {
  const calls: FakeFetch['calls'] = []
  const f = (async (input: any, init: any = {}) => {
    const url = new URL(String(input))
    const method = (init.method ?? 'GET').toUpperCase()
    calls.push({ url: url.toString(), method, headers: { ...(init.headers ?? {}) }, body: typeof init.body === 'string' ? init.body : null })
    for (const r of routes) {
      if (r.method && r.method !== method) continue
      if (r.host && r.host !== url.hostname) continue
      if (r.path && (typeof r.path === 'string' ? r.path !== url.pathname : !r.path.test(url.pathname))) continue
      if (r.when && !r.when(url, init)) continue
      if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      return r.reply(url, init)
    }
    throw new Error('unexpected request (no fixture): ' + method + ' ' + url)
  }) as FakeFetch
  f.calls = calls
  return f
}

export const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } })
export const html = (s: string, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })
export const bytes = (b: Uint8Array, type: string, status = 200) => new Response(b as any, { status, headers: { 'content-type': type, 'content-length': String(b.byteLength) } })
/** A response that never arrives until the request is aborted. */
export const hang: Handler = (_u, init) => new Promise((_res, rej) => {
  const s = init.signal as AbortSignal | undefined
  s?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
})

export const silentLog = { info() {}, warn() {}, error() {} }

export function makeDeps(fetchImpl: FakeFetch, over: Partial<ReaderDeps> = {}): ReaderDeps {
  return { fetch: fetchImpl as any, signal: new AbortController().signal, tmpDir: mkdtempSync(join(tmpdir(), 'sn-readers-')), tools: { ytDlp: null, ffmpeg: null }, transcriber: null, log: silentLog, ...over }
}

export function fakeTranscriber(opts: { languages?: string[]; fail?: boolean; segments?: Segment[] } = {}): Transcriber & { calls: { path: string; lang: string | null }[] } {
  const calls: { path: string; lang: string | null }[] = []
  return {
    languages: opts.languages ?? ['auto', 'zh', 'en', 'yue', 'ja', 'ko'],
    calls,
    async transcribeFile(path: string, lang: string | null) {
      calls.push({ path, lang })
      if (opts.fail) throw new Error('stt crashed')
      return opts.segments ?? [{ startMs: 0, endMs: 30000, text: 'local words one' }, { startMs: 30000, endMs: 52000, text: 'local words two' }]
    },
  }
}

/** Environment switches for the fake yt-dlp / ffmpeg scripts (they inherit process.env). */
export function fakeToolEnv(vars: Record<string, string | undefined>): void {
  for (const k of ['FAKE_YTDLP_SUBS', 'FAKE_YTDLP_FAIL', 'FAKE_YTDLP_URL', 'FAKE_YTDLP_JSON', 'FAKE_FFMPEG_NOAUDIO', 'FAKE_TOOL_LOG']) delete process.env[k]
  for (const [k, v] of Object.entries(vars)) if (v !== undefined) process.env[k] = v
}
