/**
 * Harness server: serves the harness page and bundle, and a mock of the Host API (/api/smart-notes/*) with in-memory fixture data,
 * SSE events, raw-body uploads and generated images. Run: node test/harness/server.ts [port]
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Note, Source, Tip } from '../../src/shared/types.ts'
import { classifyUrl } from '../../src/shared/url.ts'
import { CONTENT, GRAPH, MODELS, NOTES, PROJECTS, RELATIONS, SETTINGS, TIPS, toCard } from './fixtures.ts'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..', '.out')
const port = Number(process.argv[2] ?? process.env.PORT ?? 4517)

let notes: Note[] = []
let tips: Tip[] = []
let settings = structuredClone(SETTINGS)
let seq = 100
function reset(mode: string): void {
  notes = mode === 'empty' ? [] : structuredClone(NOTES)
  tips = mode === 'empty' ? [] : structuredClone(TIPS)
  settings = structuredClone(SETTINGS)
}
reset('full')

const clients = new Set<ServerResponse>()
function broadcast(type: string, data: unknown): void { for (const c of clients) c.write('event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n') }
const unread = () => tips.filter((t) => !t.readAt).length
const nowIso = () => new Date().toISOString()
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const find = (id: string) => notes.find((n) => n.id === id)
class HttpErr extends Error { code: string; constructor(code: string) { super(code); this.code = code } }
const need = (id: string) => { const n = find(id); if (!n) throw new HttpErr('not_found'); return n }
function setStatus(n: Note, status: Note['status'], reason: Note['statusReason'] = null) {
  n.status = status; n.statusReason = reason; n.updatedAt = nowIso()
  broadcast('note', { id: n.id, status, statusReason: reason, updatedAt: n.updatedAt })
}
function simulate(n: Note) {
  setStatus(n, 'queued')
  setTimeout(() => { for (const s of n.sources) if (s.status === 'pending') s.status = 'reading'; setStatus(n, 'reading') }, 1200)
  setTimeout(() => { for (const s of n.sources) if (s.status === 'reading') s.status = 'ready'; setStatus(n, 'summarizing') }, 3000)
  setTimeout(() => { setStatus(n, n.summary ? 'ready' : 'ready') }, 5000)
}

type H = (b: any) => unknown
const routes: Record<string, H> = {
  'notes.list': (b) => {
    const q = fold(String(b.q ?? '').trim())
    return notes.filter((n) => (b.view === 'trash' ? !!n.trashedAt : b.view === 'archive' ? !!n.archivedAt && !n.trashedAt : !n.archivedAt && !n.trashedAt))
      .filter((n) => !q || fold([n.title, n.body, n.summary?.executive ?? '', JSON.stringify(n.summary?.body ?? '')].join(' ')).includes(q))
      .filter((n) => (b.kinds ?? []).every((k: string) => n.sources.some((s) => s.kind === k)))
      .filter((n) => (b.labels ?? []).every((l: string) => n.labels.includes(l)))
      .sort((a, c) => (a.pinned === c.pinned ? Date.parse(c.updatedAt) - Date.parse(a.updatedAt) : a.pinned ? -1 : 1))
      .map(toCard)
  },
  'notes.get': (b) => need(b.id),
  'notes.content': (b) => CONTENT[b.id] ?? need(b.id).sources.map((s) => ({ sourceId: s.id, extract: null })),
  'notes.create': (b) => {
    const n: Note = { id: 'n-new' + ++seq, title: b.title ?? '', body: b.body ?? '', checklist: b.checklist ?? null, color: b.color ?? 'default', pinned: !!b.pinned, labels: b.labels ?? [],
      archivedAt: null, trashedAt: null, objective: b.objective ?? '', length: b.length ?? 'medium', framework: b.framework ?? 'auto', summaryLang: b.summaryLang ?? 'en', model: b.model ?? null,
      status: 'idle', statusReason: null, createdAt: nowIso(), updatedAt: nowIso(), sources: [], summary: null }
    notes.unshift(n); broadcast('notes', {}); return n
  },
  'notes.update': (b) => { const n = need(b.id); Object.assign(n, b.patch ?? {}); n.updatedAt = nowIso(); return n },
  'notes.archive': (b) => { const n = need(b.id); n.archivedAt = b.archived ? nowIso() : null; broadcast('notes', {}); return n },
  'notes.trash': (b) => { const n = need(b.id); n.trashedAt = nowIso(); broadcast('notes', {}); return n },
  'notes.restore': (b) => { const n = need(b.id); n.trashedAt = null; broadcast('notes', {}); return n },
  'notes.purge': (b) => { notes = notes.filter((n) => n.id !== b.id); broadcast('notes', {}); return {} },
  'notes.regenerate': (b) => { const n = need(b.id); Object.assign(n, b.patch ?? {}); setStatus(n, 'summarizing'); setTimeout(() => setStatus(n, 'ready'), 2500); return n },
  'notes.titles': (b) => notes.filter((n) => n.id !== b.exclude && !n.trashedAt && fold(n.title).includes(fold(String(b.q ?? '')))).slice(0, 8).map((n) => ({ id: n.id, title: n.title })),
  'sources.addUrl': (b) => {
    const n = need(b.noteId)
    const c = classifyUrl(String(b.url ?? ''))
    if (!c) throw new HttpErr('invalid_url')
    if (n.sources.length >= 10) throw new HttpErr('too_many_sources')
    if (!b.force) { const other = notes.find((x) => x.id !== n.id && x.sources.some((s) => s.url === c.url)); if (other) return { duplicate: { noteId: other.id, title: other.title } } }
    const s: Source = { id: 's-new' + ++seq, noteId: n.id, kind: c.kind, url: c.url, file: null, title: null, author: null, siteName: null, publishedAt: null, durationS: null, thumbnail: null,
      lang: null, status: 'pending', statusReason: null, transcriptOrigin: null, embed: c.embed, media: [], pasted: false, createdAt: nowIso() }
    n.sources.push(s); simulate(n); return { source: s }
  },
  'sources.remove': (b) => { const n = notes.find((x) => x.sources.some((s) => s.id === b.id)); if (!n) throw new HttpErr('not_found'); n.sources = n.sources.filter((s) => s.id !== b.id); return n },
  'sources.retry': (b) => { const n = need(b.noteId); for (const s of n.sources) if (s.status === 'failed') { s.status = 'pending'; s.statusReason = null } simulate(n); return n },
  'sources.paste': (b) => { const n = notes.find((x) => x.sources.some((s) => s.id === b.id)); if (!n) throw new HttpErr('not_found'); const s = n.sources.find((x) => x.id === b.id) as Source; s.pasted = true; s.status = 'ready'; s.statusReason = null; simulate(n); return n },
  'labels.list': () => [...new Set(notes.filter((n) => !n.trashedAt).flatMap((n) => n.labels))].sort(),
  'graph': () => GRAPH,
  'relations.list': (b) => RELATIONS[b.id] ?? [],
  'relations.reject': (b) => { RELATIONS[b.noteId] = (RELATIONS[b.noteId] ?? []).filter((r) => !(r.otherId === b.otherId && r.origin === 'agent')); return {} },
  'tips.list': (b) => tips.filter((t) => !b.noteId || t.noteId === b.noteId),
  'tips.mark': (b) => { const t = tips.find((x) => x.id === b.id); if (!t) throw new HttpErr('not_found'); t.readAt = t.readAt ?? nowIso(); if (b.action !== 'read') t.verdict = b.action; broadcast('tips', { unread: unread() }); return t },
  'projects.list': () => ({ ...PROJECTS, workspaces: PROJECTS.workspaces.map((w) => ({ ...w, excluded: settings.excludedWorkspaces.includes(w.id) })) }),
  'projects.rescan': () => ({}),
  'settings.get': () => settings,
  'settings.update': (b) => { settings = { ...settings, ...b }; return settings },
  'models.list': () => MODELS,
  'tools.status': () => ({ ytDlp: '/opt/homebrew/bin/yt-dlp', ffmpeg: null, stt: true, sttLanguages: ['auto', 'zh', 'en', 'yue', 'ja', 'ko'], llm: true }),
  'usage.today': () => ({ tokens: 128450, cap: settings.dailyTokenCap }),
}

function image(shaHex: string): string {
  const n = parseInt(shaHex.slice(0, 2), 16) || 1
  const hues = [215, 200, 190, 160, 25, 340, 260, 45, 120, 230, 10, 280, 300, 175]
  const h = hues[n % hues.length]
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="hsl(' + h + ',70%,62%)"/><stop offset="1" stop-color="hsl(' + ((h + 40) % 360) + ',65%,38%)"/></linearGradient></defs>' +
    '<rect width="1280" height="720" fill="url(#g)"/><circle cx="' + (300 + n * 37 % 700) + '" cy="300" r="220" fill="hsla(0,0%,100%,0.18)"/>' +
    '<rect x="' + (680 - n * 13 % 300) + '" y="380" width="420" height="200" rx="40" fill="hsla(0,0%,100%,0.14)"/></svg>'
}

/** Real public images for the fixture thumbnails and post media (cached); falls back to a generated image offline. */
const REAL: Record<number, string> = {
  1: 'https://i.ytimg.com/vi/Kx6txsLiUT4/hqdefault.jpg',
  11: 'https://i.ytimg.com/vi/wxD8MaD0xXk/hqdefault.jpg',
  2: 'https://pbs.twimg.com/media/DGghkJ8UAAAHrSH.jpg', 3: 'https://pbs.twimg.com/media/DGghkJ8VYAAE87W.jpg',
  4: 'https://pbs.twimg.com/media/DGghkJwUwAAM42D.jpg', 5: 'https://pbs.twimg.com/media/DGghkJwVYAA8UFT.jpg',
  6: 'https://pbs.twimg.com/media/GxC2eRAWoAA8gGQ.jpg', 7: 'https://pbs.twimg.com/media/GxC2eRJWAAAH_NM.jpg',
  8: 'https://cdn.arstechnica.net/wp-content/uploads/2023/07/exploit-vulnerability-security-1.jpg',
  9: 'https://miro.medium.com/v2/resize:fit:1017/1*CHcu2L0NmAZwCpQgmS1ByA.jpeg',
  13: 'https://media2.dev.to/dynamic/image/width=1200,height=627,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fsbandpc7nmlah5k2g8oc.jpg',
}
const realCache = new Map<string, Promise<{ buf: Buffer; type: string } | null>>()
function realImage(shaHex: string): Promise<{ buf: Buffer; type: string } | null> {
  const n = parseInt(shaHex.slice(0, 2), 16)
  const u = REAL[n]
  if (!u) return Promise.resolve(null)
  let p = realCache.get(u)
  if (!p) {
    p = fetch(u, { signal: AbortSignal.timeout(8000) }).then(async (r) => (r.ok ? { buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') ?? 'image/jpeg' } : null)).catch(() => null)
    realCache.set(u, p)
  }
  return p
}

async function body(req: IncomingMessage, max = 64 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = []; let size = 0
  for await (const c of req) { size += (c as Buffer).length; if (size > max) throw new HttpErr('too_large'); chunks.push(c as Buffer) }
  return Buffer.concat(chunks)
}
const json = (res: ServerResponse, v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)) }

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const p = url.pathname
  try {
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(await readFile(join(here, 'index.html'))); return }
    if (p.startsWith('/out/')) {
      const f = join(out, p.slice(5).replace(/\.\.+/g, ''))
      res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(await readFile(f)); return
    }
    if (p === '/harness/state') { reset(url.searchParams.get('mode') ?? 'full'); json(res, { ok: true }); return }
    if (!p.startsWith('/api/smart-notes/')) { res.writeHead(404); res.end('not found'); return }
    const name = p.slice('/api/smart-notes/'.length)
    if (name === 'version') { json(res, { ok: true, value: { version: 'dev' } }); return }
    if (name === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
      res.write('event: hello\ndata: ' + JSON.stringify({ unreadTips: unread(), statuses: notes.map((n) => ({ id: n.id, status: n.status, statusReason: n.statusReason })) }) + '\n\n')
      clients.add(res); req.on('close', () => clients.delete(res)); return
    }
    if (name === 'file') {
      const s = url.searchParams.get('sha') ?? ''
      const real = await realImage(s)
      if (real) { res.writeHead(200, { 'content-type': real.type, 'cache-control': 'max-age=3600' }); res.end(real.buf); return }
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' }); res.end(image(s)); return
    }
    if (name === 'upload') {
      const n = need(url.searchParams.get('note') ?? '')
      const fileName = decodeURIComponent(String(req.headers['x-file-name'] ?? 'file'))
      const declared = Number(req.headers['content-length'] ?? 0)
      if (declared > 50 * 1024 * 1024) { json(res, { ok: false, code: 'too_large', message: 'File larger than 50 MB' }, 413); return }
      const buf = await body(req)
      if (!/\.(pdf|docx|pptx|xlsx|csv|txt|md|markdown|html?)$/i.test(fileName)) { json(res, { ok: false, code: 'unsupported_type', message: 'type not accepted' }, 415); return }
      const s: Source = { id: 's-up' + ++seq, noteId: n.id, kind: 'file', url: null, file: { sha: 'ab'.repeat(32), name: fileName, mime: String(req.headers['content-type'] ?? ''), size: buf.length },
        title: fileName, author: null, siteName: null, publishedAt: null, durationS: null, thumbnail: null, lang: null, status: 'pending', statusReason: null, transcriptOrigin: null,
        embed: null, media: [], pasted: false, createdAt: nowIso() }
      n.sources.push(s); simulate(n); json(res, { ok: true, value: { source: s } }); return
    }
    const h = routes[name]
    if (!h || req.method !== 'POST') { json(res, { ok: false, code: 'not_found', message: 'no route ' + name }, 404); return }
    const raw = (await body(req, 1024 * 1024)).toString('utf8')
    await new Promise((r) => setTimeout(r, 40))
    json(res, { ok: true, value: h(JSON.parse(raw || '{}')) })
  } catch (e) {
    json(res, { ok: false, code: e instanceof HttpErr ? e.code : 'internal', message: e instanceof Error ? e.message : String(e) }, e instanceof HttpErr ? 400 : 500)
  }
}).listen(port, '127.0.0.1', () => console.log('harness on http://127.0.0.1:' + port + '/'))