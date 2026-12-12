/**
 * Browser end-to-end helpers: builds the harness bundle once (lock shared by parallel test files), starts the harness
 * server on a free port, launches headless Chrome through puppeteer-core and opens harness pages with every request
 * intercepted: the mock API passes through (and is recorded), media and third-party embeds get local stubs, anything
 * else is refused, so no test touches the network.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, rmdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Browser, type Frame, type HTTPRequest, type Page } from 'puppeteer-core'

const here = dirname(fileURLToPath(import.meta.url))
export const ROOT = join(here, '..', '..')
export const OUT = join(ROOT, 'test', '.out')
export const E2E_OUT = join(OUT, 'e2e')
export const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/* ---------------- build (once, shared lock) ---------------- */

async function newestMtime(dir: string): Promise<number> {
  let max = 0
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) max = Math.max(max, await newestMtime(p))
    else max = Math.max(max, (await stat(p)).mtimeMs)
  }
  return max
}

async function bundleIsFresh(): Promise<boolean> {
  try {
    const built = (await stat(join(OUT, 'harness.js'))).mtimeMs
    await stat(join(OUT, 'theme.css'))
    const src = Math.max(await newestMtime(join(ROOT, 'src', 'client')), await newestMtime(join(ROOT, 'src', 'shared')), await newestMtime(join(ROOT, 'test', 'harness')))
    return built >= src
  } catch { return false }
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(cmd + ' ' + args.join(' ') + ' failed: ' + err))))
  })
}

/** Builds test/.out/harness.js when a client, shared or harness file is newer. Parallel test files wait on one lock. */
export async function ensureBuilt(): Promise<void> {
  await mkdir(OUT, { recursive: true })
  const lock = join(OUT, '.e2e-build.lock')
  for (let i = 0; i < 1200; i++) {
    try { await mkdir(lock) } catch {
      try { if (Date.now() - (await stat(lock)).mtimeMs > 120_000) await rmdir(lock) } catch { /* gone */ }
      await sleep(100); continue
    }
    try {
      if (!(await bundleIsFresh())) await run(process.execPath, [join(ROOT, 'test', 'harness', 'build.mjs')])
    } finally { await rmdir(lock).catch(() => undefined) }
    return
  }
  throw new Error('build lock not released')
}

/* ---------------- server ---------------- */

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => resolve(port)) })
  })
}

export interface Harness { base: string; port: number; stop(): Promise<void> }

export async function startHarness(): Promise<Harness> {
  await ensureBuilt()
  for (let attempt = 0; attempt < 3; attempt++) {
    const port = await freePort()
    const child: ChildProcess = spawn(process.execPath, [join(ROOT, 'test', 'harness', 'server.ts'), String(port)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    const ok = await new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(false), 15_000)
      child.stdout?.on('data', (d) => { if (String(d).includes('harness on')) { clearTimeout(t); resolve(true) } })
      child.on('exit', () => { clearTimeout(t); resolve(false) })
    })
    if (!ok) { child.kill(); continue }
    return {
      port, base: 'http://127.0.0.1:' + port + '/',
      stop: () => new Promise<void>((r) => { if (child.exitCode !== null) return r(); child.once('exit', () => r()); child.kill() }),
    }
  }
  throw new Error('harness server did not start')
}

/* ---------------- browser ---------------- */

/** Headless Chrome ("new" headless). Puppeteer's default argument list makes Chrome exit at once in this environment,
 * so the arguments are explicit (same approach as test/harness/shoot.mjs, which spawns Chrome itself). */
export async function launch(): Promise<Browser> {
  const profile = await mkdtemp(join(tmpdir(), 'sn-e2e-'))
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    ignoreDefaultArgs: true,
    pipe: false,
    args: ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
      '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-features=IsolateOrigins,site-per-process,Translate',
      '--disable-site-isolation-trials', '--window-size=1600,1000', 'about:blank'],
    defaultViewport: null,
  })
  browser.once('disconnected', () => { void rm(profile, { recursive: true, force: true }).catch(() => undefined) })
  return browser
}

/** A small SVG served for every media file so the mock server never fetches a real image. */
function mediaSvg(sha: string): string {
  const n = parseInt(sha.slice(0, 2), 16) || 1
  const h = (n * 47) % 360
  return '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="hsl(' + h + ',60%,55%)"/>' +
    '<circle cx="320" cy="180" r="90" fill="hsla(0,0%,100%,.3)"/></svg>'
}

export type EmbedMode = 'ok' | 'refuse' | 'deny' | 'hang'
export type Provider = 'youtube' | 'x' | 'instagram'
/** Stub of an embed page: records every postMessage it receives in window.__msgs; in 'refuse' mode it answers the YouTube
 * "listening" handshake with onError 150 (embedding disabled by the owner), the way the real player does. */
function embedStub(provider: string, mode: EmbedMode): string {
  return '<!doctype html><html><body style="margin:0;background:#111;color:#eee;font:14px sans-serif"><p>stub ' + provider + ' embed</p><script>' +
    'window.__msgs=[];addEventListener("message",function(e){window.__msgs.push(e.data);' +
    (mode === 'refuse' ? 'try{var d=typeof e.data==="string"?JSON.parse(e.data):e.data;if(d&&d.event==="listening")parent.postMessage(JSON.stringify({event:"onError",info:150,id:1,channel:"widget"}),"*")}catch(_){}' : '') +
    '});</script></body></html>'
}

export interface ApiCall { name: string; body: any; url: string; headers: Record<string, string>; at: number }

export interface OpenOptions {
  /** Query string of the harness page, without '?': lang, theme, nav, empty, click, full. */
  query?: string
  width?: number
  height?: number
  /** prefers-reduced-motion: reduce (NFR-07). */
  reducedMotion?: boolean
  /** Responses that replace the mock API's: route name -> value (wrapped in the ok envelope). */
  overrides?: Record<string, (body: any) => unknown>
  /** How each embed host answers: ok (stub page), refuse (YouTube onError 150), deny (403 + X-Frame-Options: DENY), hang (never answers). */
  embeds?: Partial<Record<Provider, EmbedMode>>
  /** Holds a mock API response: the server answers at request time, the page receives it after the returned delay (ms). */
  lag?: (name: string, body: any, nth: number) => number
}

export interface Opened {
  page: Page
  calls: ApiCall[]
  /** Native dialogs (alert/confirm/prompt) the page tried to open. */
  dialogs: string[]
  errors: string[]
  embedRequests: { provider: Provider; url: string }[]
  close(): Promise<void>
}

export function nav(o: { tab?: 'notes' | 'tips'; view?: string; noteId?: string | null }): string {
  return 'nav=' + encodeURIComponent(JSON.stringify({ tab: 'notes', view: 'notes', noteId: null, ...o }))
}

export async function open(browser: Browser, h: Harness, o: OpenOptions = {}): Promise<Opened> {
  const page = await browser.newPage()
  const width = o.width ?? 1440, height = o.height ?? (width < 600 ? 844 : 960)
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: false, hasTouch: false })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: o.reducedMotion ? 'reduce' : 'no-preference' }])
  const calls: ApiCall[] = []
  const dialogs: string[] = []
  const errors: string[] = []
  const embedRequests: Opened['embedRequests'] = []
  const embeds: Partial<Record<Provider, EmbedMode>> = { youtube: 'ok', x: 'ok', instagram: 'ok', ...(o.embeds ?? {}) }
  page.on('dialog', (d) => { dialogs.push(d.type() + ': ' + d.message()); void d.dismiss() })
  page.on('pageerror', (e) => { errors.push(String((e as Error)?.message ?? e)) })
  await page.setRequestInterception(true)
  const local = new URL(h.base).host
  page.on('request', (req: HTTPRequest) => { void route(req) })
  async function route(req: HTTPRequest): Promise<void> {
    if (req.isInterceptResolutionHandled()) return
    const u = new URL(req.url())
    try {
      if (u.host === local) {
        if (u.pathname.startsWith('/api/smart-notes/')) {
          const name = u.pathname.slice('/api/smart-notes/'.length)
          if (name === 'file') return void (await req.respond({ status: 200, contentType: 'image/svg+xml', body: mediaSvg(u.searchParams.get('sha') ?? '') }))
          let body: any = null
          const raw = req.postData()
          if (raw && name !== 'upload') { try { body = JSON.parse(raw) } catch { body = raw } }
          calls.push({ name, body, url: req.url(), headers: req.headers(), at: Date.now() })
          const ov = o.overrides?.[name]
          if (ov) return void (await req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, value: ov(body) }) }))
          const nth = calls.filter((c) => c.name === name).length
          const hold = o.lag?.(name, body, nth) ?? 0
          if (hold > 0 && req.method() === 'POST') {
            const r = await fetch(req.url(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ?? '{}' })
            const text = await r.text()
            await sleep(hold)
            return void (await req.respond({ status: r.status, contentType: 'application/json', body: text }))
          }
        }
        return void (await req.continue())
      }
      if (/(^|\.)youtube-nocookie\.com$/.test(u.hostname)) return stub(req, 'youtube')
      if (u.hostname === 'platform.twitter.com') return stub(req, 'x')
      if (/(^|\.)instagram\.com$/.test(u.hostname)) return stub(req, 'instagram')
      return void (await req.abort('blockedbyclient'))
    } catch { /* page closed */ }
  }
  async function stub(req: HTTPRequest, p: Provider): Promise<void> {
    if (req.resourceType() !== 'document') return void (await req.abort('blockedbyclient'))
    embedRequests.push({ provider: p, url: req.url() })
    const mode = embeds[p] ?? 'ok'
    if (mode === 'hang') return // never answered: the frame never loads
    if (mode === 'deny') return void (await req.respond({ status: 403, contentType: 'text/html', headers: { 'x-frame-options': 'DENY' }, body: 'refused' }))
    await req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: embedStub(p, mode) })
  }
  const url = h.base + (o.query ? '?' + o.query : '')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.sn-app', { timeout: 15_000 })
  return { page, calls, dialogs, errors, embedRequests, close: () => page.close().catch(() => undefined) }
}

/** Opens a page, runs fn and always closes the page. */
export async function withPage<T>(browser: Browser, h: Harness, o: OpenOptions, fn: (x: Opened) => Promise<T>): Promise<T> {
  const x = await open(browser, h, o)
  try { return await fn(x) } finally { await x.close() }
}

/** Waits until fn() is truthy in the page. */
export async function until(page: Page, fn: string | ((...a: any[]) => unknown), timeout = 8000, ...args: unknown[]): Promise<void> {
  await page.waitForFunction(fn as any, { timeout, polling: 50 }, ...(args as any[]))
}

/** Waits for a recorded API call matching the name (and predicate). */
export async function waitCall(calls: ApiCall[], name: string, pred: (c: ApiCall) => boolean = () => true, timeout = 8000): Promise<ApiCall> {
  const t0 = Date.now()
  for (;;) {
    const c = calls.find((x) => x.name === name && pred(x))
    if (c) return c
    if (Date.now() - t0 > timeout) throw new Error('no ' + name + ' call within ' + timeout + ' ms; calls: ' + calls.map((x) => x.name).join(', '))
    await sleep(25)
  }
}

export async function boardReady(page: Page): Promise<void> {
  await page.waitForSelector('.sn-board .sn-card', { timeout: 15_000 })
}
/** Board loaded and the refetch triggered by the live "hello" event answered (no list request in flight). */
export async function boardSettled(page: Page, calls: ApiCall[]): Promise<void> {
  await boardReady(page)
  await waitCall(calls, 'notes.list', (c) => calls.filter((x) => x.name === 'notes.list').indexOf(c) === 1, 5000).catch(() => undefined)
  await sleep(300)
}
export async function detailReady(page: Page, title?: string): Promise<void> {
  await page.waitForSelector('.sn-detail .sn-detail__header h1', { timeout: 15_000 })
  if (title) await until(page, (t: string) => document.querySelector('.sn-detail__header h1')?.textContent === t, 8000, title)
}

/** Clicks (DOM click) the first element matching selector whose trimmed text equals text. */
export async function clickText(page: Page, selector: string, text: string): Promise<void> {
  const ok = await page.evaluate((s, t) => {
    const el = [...document.querySelectorAll<HTMLElement>(s)].find((e) => (e.textContent ?? '').trim() === t)
    if (!el) return false
    el.scrollIntoView({ block: 'center' }); el.click(); return true
  }, selector, text)
  if (!ok) throw new Error('no ' + selector + ' with text ' + JSON.stringify(text))
}

/** A real pointer click at the centre of the element (after scrolling it into view). */
export async function pointerClick(page: Page, selector: string): Promise<void> {
  const el = await page.waitForSelector(selector, { visible: true, timeout: 8000 })
  if (!el) throw new Error('missing ' + selector)
  await el.scrollIntoView()
  await el.click()
}

export function frameOf(page: Page, host: RegExp): Frame | undefined {
  return page.frames().find((f) => host.test(f.url()))
}

/** Dispatches a paste of plain text on the element (what Cmd+V delivers to the page). */
export async function pasteText(page: Page, selector: string, text: string): Promise<void> {
  await page.evaluate((s, t) => {
    const el = document.querySelector<HTMLElement>(s)
    if (!el) throw new Error('missing ' + s)
    el.focus()
    const dt = new DataTransfer()
    dt.setData('text/plain', t)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, selector, text)
}
