/**
 * Host core tests: store, queue/pipeline and API of SmartNotesApp, driven with fake readers / ai / knowledge / llm.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SmartNotesApp, localDay } from '../../src/host/app.ts'
import { Store } from '../../src/host/store.ts'
import { SnError } from '../../src/host/contracts.ts'
import type { AiModule, KnowledgeModule, LlmClient, ReadersModule, ReadOutput, SummarizeInput } from '../../src/host/contracts.ts'
import type { Summary, ModelRef } from '../../src/shared/types.ts'
import { classifyUrl } from '../../src/shared/url.ts'

const quiet = { info() {}, warn() {}, error() {} }
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')

export function summary(over: Partial<Summary> = {}): Summary {
  return { version: 1, lang: 'en', length: 'medium', framework: 'outline', chosenByAuto: false, executive: 'Spec driven development with agents.',
    body: { kind: 'outline', items: [{ text: 'Specs first', cites: [], children: [] }] }, objective: null, visuals: [],
    keywords: ['spec', 'agents', 'sdd'], entities: ['Kiro'], model: { provider: 'fake', model: 'm' }, usage: { inputTokens: 10, outputTokens: 5 }, createdAt: new Date().toISOString(), ...over }
}

function out(over: Partial<ReadOutput> = {}): ReadOutput {
  return { title: 'A page', author: 'Ann', siteName: 'Site', publishedAt: null, durationS: null, thumbnailUrl: null, text: 'The article text about specifications and agents.',
    pages: null, segments: null, transcriptOrigin: null, media: [], embed: null, truncated: false, ...over }
}

interface Rig { app: SmartNotesApp; dir: string; calls: Record<string, unknown[]>; readImpl: { fn: (u: string | null) => Promise<ReadOutput> }; sumImpl: { fn: (i: SummarizeInput) => Promise<Summary> }; llm: LlmClient & { vision: boolean } }
function rig(opts: { workers?: number } = {}): Rig {
  const dir = mkdtempSync(join(tmpdir(), 'sn-core-'))
  const calls: Record<string, unknown[]> = { read: [], summarize: [], describe: [], transcribe: [], relate: [], scan: [], card: [], tips: [] }
  const readImpl = { fn: async (_u: string | null) => out() }
  const sumImpl = { fn: async (_i: SummarizeInput) => summary() }
  const readers: ReadersModule = {
    classifyUrl,
    readSource: async (input) => { calls.read!.push(input); return readImpl.fn(input.url) },
    downloadMedia: async (url, d) => { const p = join(d, 'm-' + Math.random().toString(36).slice(2)); writeFileSync(p, Buffer.concat([PNG, Buffer.from(url)])); return { path: p, mime: 'image/png', size: PNG.length + url.length } },
    transcribeMedia: async (url) => { calls.transcribe!.push(url); return { segments: [{ startMs: 0, endMs: 1000, text: 'hello from video' }], origin: 'local' } },
    sniffFile: async (_p, name) => ({ mime: name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream', accepted: name.endsWith('.pdf') }),
    findTools: async () => ({ ytDlp: null, ffmpeg: null }),
    createTranscriber: () => null,
  }
  const llm = {
    vision: true,
    available: () => true,
    call: async () => { throw new Error('not used') },
    catalog: async () => ({ dshDefault: { provider: 'fake', model: 'm' }, groups: [] }),
    resolve: (m: ModelRef | null) => m ?? { provider: 'fake', model: 'm' },
    supportsImages: async () => llm.vision,
    contextWindow: async () => 100000,
  }
  const ai: AiModule = {
    createLlmClient: () => llm,
    summarizeNote: async (input) => { calls.summarize!.push(input); return sumImpl.fn(input) },
    describeImage: async (img, _l, o) => { calls.describe!.push(o.model); return { description: 'a chart', visibleText: 'Q3 revenue' } },
    sanitizeSvg: (s) => s,
  }
  const knowledge: KnowledgeModule = {
    relateNote: async (note, cands) => { calls.relate!.push([note.id, cands.map((c) => c.id)]); return cands.map((c) => ({ otherId: c.id, score: 80, reason: 'Both are about specs.' })) },
    scanProjects: async (ws) => { calls.scan!.push(ws); return [{ id: 'p1', workspaceId: 'w1', workspaceTitle: 'agentic', path: '/x/agentic', name: 'agentic', kind: 'workspace', files: [{ rel: 'AGENTS.md', text: 'spec driven' }], contentHash: 'h1' }] },
    buildProjectCard: async (p) => { calls.card!.push(p.id); return { purpose: 'Agentic SDLC', stack: ['ts'], goals: ['sdd'], keywords: ['spec', 'agents'] } },
    scoreTips: async (note, projects) => { calls.tips!.push(note.id); return projects.map((p) => ({ projectId: p.id, score: 85, why: 'It uses specs.', how: 'Adopt EARS.' })) },
  }
  const app = new SmartNotesApp({ dataDir: dir, workers: opts.workers ?? 2, readers, ai, knowledge, log: quiet, version: 't', fetch: (async () => { throw new Error('no network') }) as unknown as typeof fetch })
  app.llm = llm
  app.workspaces = () => [{ id: 'w1', title: 'agentic', path: '/x/agentic' }]
  return { app, dir, calls, readImpl, sumImpl, llm }
}
async function waitFor(cond: () => boolean, ms = 4000): Promise<void> {
  const t0 = Date.now()
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await new Promise((r) => setTimeout(r, 10)) }
}
const call = <T = any>(r: Rig, name: string, body: unknown = {}): Promise<T> => r.app.call(name, body) as Promise<T>
function done(r: Rig): void { r.app.stop(); rmSync(r.dir, { recursive: true, force: true }) }

test('[REQ-03.1–3][REQ-04.1] voice checks revision and passes only saved input', async () => {
  const r = rig()
  try {
    const n = await call(r,'notes.create',{body:'primeiro'})
    const updated = await call(r,'notes.update',{id:n.id,expectedRevision:n.updatedAt,patch:{body:'versão final'}})
    await assert.rejects(call(r,'notes.update',{id:n.id,expectedRevision:'stale',patch:{body:'outra'}}))
    const params = {id:n.id,expectedRevision:updated.updatedAt,project:'IGOS',task:'teste',requestId:'test-123456789012345'}
    const inputs:string[] = []
    r.app.dispatchNote = async ({context}) => { inputs.push(context); return {sent:true,sessionId:'test'} }
    await assert.rejects(call(r,'notes.startSession',{...params,excerpt:'ausente'}))
    await assert.rejects(call(r,'notes.startSession',{...params,expectedRevision:'stale'}))
    await call(r,'notes.startSession',params)
    assert.equal(inputs.length,1)
    assert.equal(JSON.parse(inputs[0]!).body,'versão final')
  } finally { done(r) }
})

test('[REQ-02.3] [NFR-20] notes, sources and summaries survive a restart of the store', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'Keep me', body: 'hello', urls: ['https://example.com/blog/post'] })
  r.app.kick(); await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  r.app.stop()
  const s2 = new Store(r.dir)
  const again = s2.getNote(n.id)!
  assert.equal(again.title, 'Keep me'); assert.equal(again.sources.length, 1); assert.ok(again.summary)
  s2.close(); rmSync(r.dir, { recursive: true, force: true })
})

test('[REQ-01.6] [REQ-02.4] pinned notes first, then newest modified', async () => {
  const r = rig()
  const a = await call(r, 'notes.create', { title: 'a' }); await new Promise((x) => setTimeout(x, 5))
  const b = await call(r, 'notes.create', { title: 'b' }); await new Promise((x) => setTimeout(x, 5))
  const c = await call(r, 'notes.create', { title: 'c' })
  await call(r, 'notes.update', { id: a.id, patch: { pinned: true } })
  assert.deepEqual((await call<any[]>(r, 'notes.list', { view: 'notes' })).map((x) => x.title), ['a', 'c', 'b'])
  await call(r, 'notes.update', { id: a.id, patch: { pinned: false } })
  assert.equal((await call<any[]>(r, 'notes.list', { view: 'notes' }))[0].pinned, false)
  void b; void c; done(r)
})

test('[REQ-02.5] labels are saved and listed', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'x', labels: ['ai', 'sdd'] })
  await call(r, 'notes.update', { id: n.id, patch: { labels: ['ai'] } })
  assert.deepEqual((await call(r, 'notes.get', { id: n.id })).labels, ['ai'])
  assert.deepEqual(await call(r, 'labels.list'), ['ai'])
  done(r)
})

test('[REQ-02.7] search matches title, body, extracted content and summary ignoring case and accents; CJK by substring', async () => {
  const r = rig()
  r.readImpl.fn = async () => out({ text: 'Conteúdo extraído sobre Orquestração de agentes' })
  r.sumImpl.fn = async () => summary({ executive: 'Resumo executivo único' })
  const a = await call(r, 'notes.create', { title: 'Reunião de Ação', body: 'café' })
  const b = await call(r, 'notes.create', { title: 'other', urls: ['https://example.com/blog/x'] })
  const c = await call(r, 'notes.create', { title: '智能笔记应用', body: '' })
  r.app.kick(); await waitFor(() => r.app.store.getNote(b.id)?.status === 'ready')
  const ids = async (q: string) => (await call<any[]>(r, 'notes.list', { view: 'notes', q })).map((x) => x.id)
  assert.deepEqual(await ids('reuniao acao'), [a.id])
  assert.deepEqual(await ids('CAFE'), [a.id])
  assert.deepEqual(await ids('orquestracao'), [b.id])
  assert.deepEqual(await ids('unico'), [b.id])
  assert.deepEqual(await ids('笔记'), [c.id])
  assert.deepEqual(await ids('智能笔记'), [c.id])
  assert.deepEqual(await ids('nothing-here'), [])
  done(r)
})

test('[REQ-02.8] source type and label filters combine with AND', async () => {
  const r = rig()
  const yt = await call(r, 'notes.create', { title: 'v', labels: ['ai'], urls: ['https://youtu.be/dQw4w9WgXcQ'] })
  await call(r, 'notes.create', { title: 'w', labels: ['ai'], urls: ['https://example.com/blog/a'] })
  await call(r, 'notes.create', { title: 'z', labels: ['other'], urls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] })
  const res = await call<any[]>(r, 'notes.list', { view: 'notes', kinds: ['youtube'], labels: ['ai'] })
  assert.deepEqual(res.map((x) => x.id), [yt.id])
  done(r)
})

test('[REQ-02.9] [REQ-02.12] archive leaves the board; trash and restore keep sources and summary', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'arch', urls: ['https://example.com/blog/a'] })
  r.app.kick(); await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  await call(r, 'notes.archive', { id: n.id, archived: true })
  assert.equal((await call<any[]>(r, 'notes.list', { view: 'notes' })).length, 0)
  assert.equal((await call<any[]>(r, 'notes.list', { view: 'archive' })).length, 1)
  await call(r, 'notes.archive', { id: n.id, archived: false })
  await call(r, 'notes.trash', { id: n.id })
  assert.equal((await call<any[]>(r, 'notes.list', { view: 'trash' })).length, 1)
  const back = await call(r, 'notes.restore', { id: n.id })
  assert.equal(back.trashedAt, null); assert.equal(back.sources.length, 1); assert.ok(back.summary)
  assert.equal((await call<any[]>(r, 'notes.list', { view: 'notes' })).length, 1)
  done(r)
})

test('[REQ-02.11] notes in the trash for 30 days are purged', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'old' })
  await call(r, 'notes.trash', { id: n.id })
  assert.deepEqual(r.app.store.purgeExpiredTrash(Date.now() + 29 * 86400_000), [])
  assert.deepEqual(r.app.store.purgeExpiredTrash(Date.now() + 30 * 86400_000 + 1000), [n.id])
  assert.equal(r.app.store.getNote(n.id), null)
  done(r)
})

test('[REQ-03.6] text that is not an http(s) URL creates no source', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'x' })
  await assert.rejects(call(r, 'sources.addUrl', { noteId: n.id, url: 'not a url' }), (e: any) => e.code === 'invalid_url')
  await assert.rejects(call(r, 'sources.addUrl', { noteId: n.id, url: 'ftp://x.org/a' }), (e: any) => e.code === 'invalid_url')
  assert.equal((await call(r, 'notes.get', { id: n.id })).sources.length, 0)
  done(r)
})

test('[REQ-03.11] [REQ-03.13] duplicate URL returns the holding note; Add anyway adds it', async () => {
  const r = rig()
  const a = await call(r, 'notes.create', { title: 'first', urls: ['https://example.com/blog/dup'] })
  const b = await call(r, 'notes.create', { title: 'second' })
  const res = await call(r, 'sources.addUrl', { noteId: b.id, url: 'https://example.com/blog/dup' })
  assert.deepEqual(res, { duplicate: { noteId: a.id, title: 'first' } })
  const forced = await call(r, 'sources.addUrl', { noteId: b.id, url: 'https://example.com/blog/dup', force: true })
  assert.ok(forced.source.id)
  done(r)
})

test('[REQ-03.14] the 11th source is refused', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'many' })
  for (let i = 0; i < 10; i++) await call(r, 'sources.addUrl', { noteId: n.id, url: 'https://example.com/blog/' + i, force: true })
  await assert.rejects(call(r, 'sources.addUrl', { noteId: n.id, url: 'https://example.com/blog/11', force: true }), (e: any) => e.code === 'too_many_sources')
  done(r)
})

test('[REQ-03.4] [REQ-03.5] [REQ-03.12] upload refuses unaccepted types and files over 50 MB with types and limit', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'files' })
  const up = (name: string, body: BodyInit, headers: Record<string, string> = {}) => r.app.upload(new Request('http://h/api/smart-notes/upload?note=' + n.id, { method: 'POST', body, headers: { 'x-file-name': encodeURIComponent(name), ...headers }, duplex: 'half' } as RequestInit))
  const bad = await (await up('virus.exe', 'MZ....')).json()
  assert.equal(bad.code, 'unsupported_type'); assert.ok(bad.data.accepted.includes('PDF')); assert.equal(bad.data.maxBytes, 50 * 1024 * 1024)
  const big = await (await up('big.pdf', 'x', { 'content-length': String(51 * 1024 * 1024) })).json()
  assert.equal(big.code, 'too_large'); assert.equal(big.data.maxBytes, 50 * 1024 * 1024)
  const ok = await (await up('doc.pdf', '%PDF-1.4 hello')).json()
  assert.equal(ok.ok, true); assert.equal(ok.value.source.kind, 'file'); assert.equal(ok.value.source.file.name, 'doc.pdf')
  const f = await r.app.file(new Request('http://h/api/smart-notes/file?sha=' + ok.value.source.file.sha))
  assert.equal(f.status, 200); assert.equal(await f.text(), '%PDF-1.4 hello')
  const part = await r.app.file(new Request('http://h/api/smart-notes/file?sha=' + ok.value.source.file.sha, { headers: { range: 'bytes=0-3' } }))
  assert.equal(part.status, 206); assert.equal(await part.text(), '%PDF')
  done(r)
})

test('[REQ-04.1] [REQ-04.10] [REQ-06.1] saving a source starts reading and summarizing without user action', async () => {
  const r = rig()
  const seen: string[] = []
  r.app.bus.on((type, d: any) => { if (type === 'note') seen.push(d.status) })
  const n = await call(r, 'notes.create', { title: 't', urls: ['https://example.com/blog/a'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  assert.deepEqual(seen.filter((s, i) => s !== seen[i - 1]), ['queued', 'reading', 'summarizing', 'ready'])
  assert.equal(r.calls.summarize!.length, 1)
  done(r)
})

test('[REQ-04.11] [REQ-04.12] a failed source shows the reason; Retry re-reads only failed sources', async () => {
  const r = rig()
  r.readImpl.fn = async (u) => { if (u?.includes('bad')) throw new SnError('http_404'); return out() }
  const n = await call(r, 'notes.create', { title: 't', urls: ['https://example.com/blog/good'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  const only = await call(r, 'notes.create', { title: 'only bad', urls: ['https://example.com/blog/bad'] })
  await waitFor(() => r.app.store.getNote(only.id)?.status === 'failed')
  assert.equal(r.app.store.getNote(only.id)!.statusReason, 'http_404')
  assert.equal(r.app.store.getNote(only.id)!.sources[0]!.statusReason, 'http_404')
  r.readImpl.fn = async () => out()
  const before = r.calls.read!.length
  await call(r, 'sources.retry', { noteId: only.id })
  await waitFor(() => r.app.store.getNote(only.id)?.status === 'ready')
  assert.equal(r.calls.read!.length - before, 1)
  done(r)
})

test('[REQ-04.13] pasted text becomes the extracted content and is summarized', async () => {
  const r = rig()
  r.readImpl.fn = async () => { throw new SnError('login_required') }
  const n = await call(r, 'notes.create', { title: 'p', urls: ['https://www.instagram.com/p/ABCDEF123/'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'failed')
  const src = r.app.store.getNote(n.id)!.sources[0]!
  await call(r, 'sources.paste', { id: src.id, text: 'Pasted caption about agents and specs, long enough.' })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  const input = r.calls.summarize!.at(-1) as SummarizeInput
  assert.equal(input.sources[0]!.extract!.text, 'Pasted caption about agents and specs, long enough.')
  assert.equal(r.app.store.getNote(n.id)!.sources[0]!.pasted, true)
  done(r)
})

test('[REQ-04.15] a text-only note is summarized from 150 words, not below', async () => {
  const r = rig()
  const short = await call(r, 'notes.create', { title: 's', body: 'word '.repeat(149) })
  const long = await call(r, 'notes.create', { title: 'l', body: 'word '.repeat(150) })
  const jobs = r.app.store.db.prepare("SELECT note_id FROM jobs WHERE kind = 'process'").all() as { note_id: string }[]
  assert.deepEqual(jobs.map((j) => j.note_id), [long.id])
  r.app.store.db.prepare('UPDATE jobs SET not_before = NULL').run(); r.app.kick()
  await waitFor(() => r.app.store.getNote(long.id)?.status === 'ready')
  assert.equal(r.app.store.getNote(short.id)!.status, 'idle')
  done(r)
})

test('[REQ-04.17] [REQ-04.18] [REQ-04.20] post images are saved and described; post videos are transcribed', async () => {
  const r = rig()
  r.readImpl.fn = async () => out({ media: [{ kind: 'image', url: 'https://cdn/x1.png', posterUrl: null, width: 10, height: 10 }, { kind: 'video', url: 'https://cdn/v.mp4', posterUrl: 'https://cdn/p.png', width: null, height: null }, { kind: 'image', url: 'https://cdn/x2.png', posterUrl: null, width: 10, height: 10 }] })
  const n = await call(r, 'notes.create', { title: 'post', urls: ['https://x.com/a/status/1234567890'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  const m = r.app.store.getNote(n.id)!.sources[0]!.media
  assert.deepEqual(m.map((x) => x.kind), ['image', 'video', 'image'])
  assert.ok(m[0]!.sha && r.app.store.blobMeta(m[0]!.sha)); assert.ok(m[1]!.posterSha)
  assert.equal(m[0]!.described, 'yes'); assert.equal(m[0]!.visibleText, 'Q3 revenue')
  assert.equal(m[1]!.transcript![0]!.text, 'hello from video'); assert.equal(m[1]!.transcriptOrigin, 'local')
  done(r)
})

test('[REQ-04.19] without a model that reads images, post images are marked not described', async () => {
  const r = rig(); r.llm.vision = false
  r.readImpl.fn = async () => out({ media: [{ kind: 'image', url: 'https://cdn/x1.png', posterUrl: null, width: 10, height: 10 }] })
  const n = await call(r, 'notes.create', { title: 'post', urls: ['https://x.com/a/status/1234567890'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  assert.equal(r.app.store.getNote(n.id)!.sources[0]!.media[0]!.described, 'no_vision')
  assert.equal(r.calls.describe!.length, 0)
  done(r)
})

test('[REQ-06.8] Regenerate applies the new settings and replaces the summary', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'g', urls: ['https://example.com/blog/a'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  r.sumImpl.fn = async (i) => summary({ executive: 'second ' + i.note.length + ' ' + i.note.framework })
  await call(r, 'notes.regenerate', { id: n.id, patch: { length: 'detailed', framework: 'cornell' } })
  await waitFor(() => r.app.store.getNote(n.id)?.summary?.executive === 'second detailed cornell')
  assert.equal(r.calls.read!.length, 1)
  done(r)
})

test('[REQ-06.10] [REQ-03.15] the note model is passed to the summary and used for image descriptions', async () => {
  const r = rig()
  r.readImpl.fn = async () => out({ media: [{ kind: 'image', url: 'https://cdn/x1.png', posterUrl: null, width: 10, height: 10 }] })
  const model = { provider: 'claude', model: 'claude-haiku-5-5' }
  const n = await call(r, 'notes.create', { title: 'm', model, urls: ['https://x.com/a/status/1234567890'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'ready')
  assert.deepEqual((r.calls.summarize![0] as SummarizeInput).note.model, model)
  assert.deepEqual(r.calls.describe![0], model)
  done(r)
})

test('[REQ-10.3] [REQ-10.5] relations show on both notes; wikilinks give links and backlinks', async () => {
  const r = rig()
  const a = await call(r, 'notes.create', { title: 'Spec one', urls: ['https://example.com/blog/a'] })
  await waitFor(() => r.app.store.getNote(a.id)?.status === 'ready')
  const b = await call(r, 'notes.create', { title: 'Spec two', urls: ['https://example.com/blog/b'] })
  await waitFor(() => r.app.store.relations(a.id).some((x) => x.otherId === b.id))
  assert.ok(r.app.store.relations(b.id).some((x) => x.otherId === a.id && x.origin === 'agent'))
  const c = await call(r, 'notes.create', { title: 'Linker', body: 'see [[' + a.id + '|Spec one]]' })
  assert.ok((await call<any[]>(r, 'relations.list', { id: c.id })).some((x) => x.otherId === a.id && x.origin === 'link'))
  assert.ok((await call<any[]>(r, 'relations.list', { id: a.id })).some((x) => x.otherId === c.id && x.origin === 'backlink'))
  done(r)
})

test('[REQ-10.6] [REQ-10.9] graph has one node per note and edges per link or relation; filters apply', async () => {
  const r = rig()
  const a = await call(r, 'notes.create', { title: 'A', labels: ['x'] })
  const b = await call(r, 'notes.create', { title: 'B', labels: ['y'], body: 'to [[' + a.id + '|A]]' })
  const g = await call(r, 'graph', {})
  assert.equal(g.nodes.length, 2); assert.deepEqual(g.edges.map((e: any) => [e.a, e.b, e.origin]), [[b.id, a.id, 'link']])
  const gx = await call(r, 'graph', { labels: ['x'] })
  assert.deepEqual(gx.nodes.map((n: any) => n.id), [a.id]); assert.equal(gx.edges.length, 0)
  done(r)
})

test('[REQ-10.10] [REQ-10.12] a rejected relation is removed and never suggested again', async () => {
  const r = rig()
  const a = await call(r, 'notes.create', { title: 'Spec one', urls: ['https://example.com/blog/a'] })
  await waitFor(() => r.app.store.getNote(a.id)?.status === 'ready')
  const b = await call(r, 'notes.create', { title: 'Spec two', urls: ['https://example.com/blog/b'] })
  await waitFor(() => r.app.store.relations(b.id).some((x) => x.otherId === a.id))
  await call(r, 'relations.reject', { noteId: b.id, otherId: a.id })
  assert.equal(r.app.store.relations(b.id).filter((x) => x.origin === 'agent').length, 0)
  r.app.store.setRelations(b.id, [{ otherId: a.id, score: 99, reason: 'again' }])
  assert.equal(r.app.store.relations(b.id).filter((x) => x.origin === 'agent').length, 0)
  assert.deepEqual(r.app.store.relatedCandidates(b.id, ['spec', 'agents']), [])
  done(r)
})

test('[REQ-11.5] [REQ-11.6] [REQ-11.8] a ready note is scored against projects; one tip per note and project', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'SDD video', urls: ['https://youtu.be/dQw4w9WgXcQ'] })
  await waitFor(() => r.app.store.tips().length === 1)
  const tip = r.app.store.tips()[0]!
  assert.equal(tip.noteId, n.id); assert.equal(tip.projectName, 'agentic'); assert.equal(tip.why, 'It uses specs.')
  r.app.store.enqueue(n.id, 'tips'); r.app.kick()
  await waitFor(() => !r.app.store.hasJob(n.id, 'tips'))
  assert.equal(r.app.store.tips().length, 1)
  assert.equal((await call<any[]>(r, 'notes.list', { view: 'notes', projectId: 'p1' })).length, 1)
  done(r)
})

test('[REQ-11.10] [REQ-11.14] useful/dismiss are recorded; open/dismiss/useful lower the unread count', async () => {
  const r = rig()
  await call(r, 'notes.create', { title: 'SDD video', urls: ['https://youtu.be/dQw4w9WgXcQ'] })
  await waitFor(() => r.app.store.tips().length === 1)
  assert.equal(r.app.store.unreadTips(), 1)
  const t = await call(r, 'tips.mark', { id: r.app.store.tips()[0]!.id, action: 'useful' })
  assert.equal(t.verdict, 'useful'); assert.ok(t.readAt)
  assert.equal(r.app.store.unreadTips(), 0)
  done(r)
})

test('[REQ-11.12] a changed project re-scores ready notes at most once per day', async () => {
  const r = rig()
  const n = await call(r, 'notes.create', { title: 'v', urls: ['https://youtu.be/dQw4w9WgXcQ'] })
  await waitFor(() => r.app.store.tips().length === 1)
  r.app.store.db.prepare("UPDATE projects SET content_hash = 'old', last_tips_day = NULL").run()
  await r.app.scanProjects()
  assert.ok(r.app.store.hasJob(n.id, 'tips') || r.calls.tips!.length >= 2)
  r.app.store.db.prepare("DELETE FROM jobs").run()
  r.app.store.db.prepare("UPDATE projects SET content_hash = 'older'").run()
  await r.app.scanProjects()
  assert.equal(r.app.store.hasJob(n.id, 'tips'), false)
  assert.ok(r.app.store.claimProjectTipsDay('p1', localDay()) === false)
  done(r)
})

test('[REQ-11.4] excluded workspaces are passed to the scan and hidden from the project list', async () => {
  const r = rig()
  await r.app.scanProjects()
  await call(r, 'settings.update', { excludedWorkspaces: ['w1'] })
  const pl = await call(r, 'projects.list')
  assert.equal(pl.workspaces[0].excluded, true); assert.equal(pl.projects.length, 0)
  done(r)
})

test('[REQ-12.2] [REQ-12.3] [REQ-12.4] defaults apply to new notes only; factory defaults', async () => {
  const r = rig()
  const s0 = await call(r, 'settings.get')
  assert.deepEqual(s0, { defaultLength: 'medium', defaultFramework: 'auto', languageRule: 'auto', excludedWorkspaces: [], defaultModel: null, dailyTokenCap: null })
  const a = await call(r, 'notes.create', { title: 'before' })
  await call(r, 'settings.update', { defaultLength: 'short', defaultFramework: 'cornell' })
  const b = await call(r, 'notes.create', { title: 'after' })
  assert.equal((await call(r, 'notes.get', { id: a.id })).length, 'medium')
  assert.equal(b.length, 'short'); assert.equal(b.framework, 'cornell')
  done(r)
})

test('[NFR-11] [NFR-13] [NFR-23] reading starts at once; at most 2 notes at a time; the rest wait in save order', async () => {
  const r = rig({ workers: 2 })
  let active = 0; let peak = 0; const order: string[] = []
  r.readImpl.fn = async (u) => { active++; peak = Math.max(peak, active); order.push(u!); await new Promise((x) => setTimeout(x, 40)); active--; return out() }
  const t0 = Date.now()
  const ids: string[] = []
  for (let i = 0; i < 5; i++) ids.push((await call(r, 'notes.create', { title: 'n' + i, urls: ['https://example.com/blog/' + i] })).id)
  await waitFor(() => r.calls.read!.length >= 1)
  assert.ok(Date.now() - t0 < 5000)
  await waitFor(() => ids.every((id) => r.app.store.getNote(id)?.status === 'ready'), 8000)
  assert.equal(peak, 2)
  assert.deepEqual(order, [0, 1, 2, 3, 4].map((i) => 'https://example.com/blog/' + i))
  done(r)
})

test('[NFR-12] notes can be created and edited while others are processing', async () => {
  const r = rig({ workers: 1 })
  let release!: () => void; const gate = new Promise<void>((x) => { release = x })
  r.readImpl.fn = async () => { await gate; return out() }
  const a = await call(r, 'notes.create', { title: 'slow', urls: ['https://example.com/blog/slow'] })
  await waitFor(() => r.app.store.getNote(a.id)?.status === 'reading')
  const b = await call(r, 'notes.create', { title: 'quick' })
  const e = await call(r, 'notes.update', { id: b.id, patch: { body: 'edited while busy' } })
  assert.equal(e.body, 'edited while busy')
  release(); await waitFor(() => r.app.store.getNote(a.id)?.status === 'ready')
  done(r)
})

test('[NFR-21] notes left queued, reading or summarizing resume in order after a restart', async () => {
  const r = rig()
  const a = await call(r, 'notes.create', { title: 'a' }); const b = await call(r, 'notes.create', { title: 'b' })
  r.app.store.addSource(a.id, { kind: 'article', url: 'https://example.com/blog/a', file: null, title: null, author: null, siteName: null, publishedAt: null, durationS: null, thumbnail: null, lang: null, status: 'pending', statusReason: null, transcriptOrigin: null, embed: null, media: [], pasted: false })
  r.app.store.setStatus(a.id, 'reading'); r.app.store.setStatus(b.id, 'summarizing')
  r.app.stop()
  const r2 = rig(); r2.app.stop()
  const { SmartNotesApp: App } = await import('../../src/host/app.ts')
  const app2 = new App({ ...(r2.app as any).d, dataDir: r.dir })
  app2.llm = r2.llm
  await app2.start()
  await waitFor(() => app2.store.getNote(a.id)?.status === 'ready')
  assert.notEqual(app2.store.getNote(b.id)!.status, 'summarizing')
  app2.stop(); rmSync(r.dir, { recursive: true, force: true }); rmSync(r2.dir, { recursive: true, force: true })
})

test('[NFR-24] reaching the daily token cap holds summaries with the reason; raising the cap resumes', async () => {
  const r = rig()
  const hooks = r.app.llmHooks()
  r.sumImpl.fn = async () => { hooks.beforeCall(); hooks.onUsage(500, { provider: 'f', model: 'm' }, 'summary'); return summary() }
  await call(r, 'settings.update', { dailyTokenCap: 400 })
  const a = await call(r, 'notes.create', { title: 'a', urls: ['https://example.com/blog/a'] })
  await waitFor(() => r.app.store.getNote(a.id)?.status === 'ready')
  const b = await call(r, 'notes.create', { title: 'b', urls: ['https://example.com/blog/b'] })
  await waitFor(() => r.app.store.getNote(b.id)?.status === 'held')
  assert.equal(r.app.store.getNote(b.id)!.statusReason, 'token_cap')
  assert.equal((await call(r, 'usage.today')).tokens, 500)
  await call(r, 'settings.update', { dailyTokenCap: 100000 })
  await waitFor(() => r.app.store.getNote(b.id)?.status === 'ready')
  done(r)
})

test('[NFR-17] data is written only under the data folder', async () => {
  const r = rig()
  assert.ok(r.app.store.dir === r.dir && r.app.store.filesDir.startsWith(r.dir) && r.app.store.tmpDir.startsWith(r.dir))
  done(r)
})

test('[NFR-09] [NFR-10] board under 500 ms and search under 200 ms at p95 with 1,000 notes', async () => {
  const r = rig()
  const st = r.app.store
  const words = ['agent', 'spec', 'design', 'graph', 'note', 'video', 'article', 'cornell', 'outline', 'summary', 'ação', 'café']
  st.tx(() => { for (let i = 0; i < 1000; i++) st.createNote({ title: 'Note ' + i + ' ' + words[i % 12], body: Array.from({ length: 200 }, (_, k) => words[(i + k) % 12]).join(' ') }, { length: 'medium', framework: 'auto', summaryLang: 'en', model: null }) })
  const p95 = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length * 0.95)]!
  const board: number[] = []; const search: number[] = []
  for (let i = 0; i < 50; i++) { let t = performance.now(); st.list({ view: 'notes' }); board.push(performance.now() - t); t = performance.now(); st.list({ view: 'notes', q: words[i % 12] + ' note' }); search.push(performance.now() - t) }
  assert.ok(p95(board) < 500, 'board p95 ' + p95(board)); assert.ok(p95(search) < 200, 'search p95 ' + p95(search))
  done(r)
})

test('[NFR-19] a crashing reader marks the source failed and keeps the app answering', async () => {
  const r = rig()
  r.readImpl.fn = async () => { throw new TypeError('boom') }
  const n = await call(r, 'notes.create', { title: 'x', urls: ['https://example.com/blog/a'] })
  await waitFor(() => r.app.store.getNote(n.id)?.status === 'failed')
  assert.equal(r.app.store.getNote(n.id)!.statusReason, 'internal')
  assert.ok(Array.isArray(await call(r, 'notes.list', { view: 'notes' })))
  done(r)
})
