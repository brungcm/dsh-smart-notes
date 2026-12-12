/**
 * Screenshots of the harness through the Chrome DevTools Protocol (Node 24 global WebSocket, no extra dependency):
 * widths 1440 and 390, light and dark, en/pt/zh. The page height grows to the content of the plugin's scroll container.
 * Run: node test/harness/shoot.mjs [filters, comma-separated: view,lang,theme,width]
 * The harness server must be running: node test/harness/server.ts 4517
 */
import { spawn } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, '..', '.out', 'screens')
await mkdir(dir, { recursive: true })
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = process.env.HARNESS ?? 'http://127.0.0.1:4517/'
const PORT = 9337
const filters = (process.argv[2] ?? '').split(',').filter(Boolean)

const nav = (o) => encodeURIComponent(JSON.stringify({ tab: 'notes', view: 'notes', noteId: null, ...o }))
const VIEWS = {
  board: { q: '', wait: 2500 },
  detail: { q: '&nav=' + nav({ noteId: 'n-yt' }), wait: 5000 },
  editor: { q: '&click=.sn-composer__open', wait: 2500, fixed: true },
  editnote: { q: '&nav=' + nav({ noteId: 'n-yt' }) + '&click=.sn-detail__actions .sn-btn@0', wait: 3000, fixed: true },
  tips: { q: '&nav=' + nav({ tab: 'tips' }), wait: 2000 },
  graph: { q: '&nav=' + nav({ view: 'graph' }), wait: 4000, fixed: true },
  settings: { q: '&nav=' + nav({ view: 'settings' }) + '&click=.sn-disclosure', wait: 2500 },
  empty: { q: '&empty=1', wait: 1500, fixed: true },
  pdf: { q: '&nav=' + nav({ noteId: 'n-pdf' }), wait: 3000 },
  mindmap: { q: '&nav=' + nav({ noteId: 'n-web' }), wait: 2500 },
  xpost: { q: '&nav=' + nav({ noteId: 'n-x' }), wait: 5000 },
  zettel: { q: '&nav=' + nav({ noteId: 'n-z' }), wait: 2500 },
  failed: { q: '&nav=' + nav({ noteId: 'n-fail' }), wait: 2500 },
  archive: { q: '&nav=' + nav({ view: 'archive' }), wait: 1500, fixed: true },
}
const MATRIX = []
for (const lang of ['en', 'pt', 'zh']) for (const theme of ['light', 'dark']) for (const w of [1440, 390]) for (const v of Object.keys(VIEWS)) {
  if (lang !== 'en' && !['board', 'detail', 'editor', 'tips', 'settings'].includes(v)) continue
  MATRIX.push({ lang, theme, w, v })
}
const jobs = MATRIX.filter((m) => filters.every((f) => [m.v, m.lang, m.theme, String(m.w)].includes(f)))

const profile = '/tmp/sn-cdp-profile'
await rm(profile, { recursive: true, force: true })
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--no-first-run', '--window-size=1600,6200', 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ver
for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json() } catch { await sleep(200) } }
if (!ver) throw new Error('chrome did not start')

const ws = new WebSocket(ver.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
let id = 0
const pending = new Map()
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.j(new Error(m.error.message)) : p.r(m.result) } }
const send = (method, params = {}, sessionId) => new Promise((r, j) => { const i = ++id; pending.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })) })

async function shot(m) {
  const view = VIEWS[m.v]
  const url = BASE + '?lang=' + m.lang + '&theme=' + m.theme + (view.fixed ? '' : '&full=1') + view.q
  const file = join(dir, [m.v, m.lang, m.theme, m.w].join('-') + '.png')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const baseH = m.w < 600 ? 844 : 960
  const tallH = view.fixed ? baseH : (m.w < 600 ? 6000 : 3600)
  await send('Emulation.setDeviceMetricsOverride', { width: m.w, height: tallH, deviceScaleFactor: 1, mobile: m.w < 600 }, sessionId)
  // Reduced motion (NFR-07) keeps frames stable: no transitions or chart animations mid-capture.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: m.theme }] }, sessionId)
  await send('Page.enable', {}, sessionId)
  await send('Page.navigate', { url }, sessionId)
  await sleep(view.wait)
  if (process.env.EVAL) { const ev = await send('Runtime.evaluate', { expression: process.env.EVAL, returnByValue: true }, sessionId); console.log(m.v, m.w, JSON.stringify(ev.result.value)) }
  let params = { format: 'png' }
  if (!view.fixed) {
    const ev2 = await send('Runtime.evaluate', { expression: 'Math.ceil(document.querySelector(".sn-app__inner")?.getBoundingClientRect().bottom ?? 0)', returnByValue: true }, sessionId)
    const h = Math.min(8000, Math.max(baseH, Number(ev2.result.value) || baseH))
    params = { format: 'png', clip: { x: 0, y: 0, width: m.w, height: Math.min(h, tallH), scale: 1 } }
  }
  const { data } = await send('Page.captureScreenshot', params, sessionId)
  await writeFile(file, Buffer.from(data, 'base64'))
  await send('Target.closeTarget', { targetId })
  return file
}
const out = []
for (let i = 0; i < jobs.length; i += 3) out.push(...(await Promise.all(jobs.slice(i, i + 3).map(shot))))
console.log(out.join('\n'))
ws.close(); chrome.kill()