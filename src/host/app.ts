/**
 * SmartNotesApp: wires the store, the job queue (pipeline), the readers, the AI and knowledge modules, the project
 * index and the HTTP API. Host-framework free so tests can drive it with fakes; src/host/index.ts adapts it to DSH.
 */
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type {
  ApiName, Extract, ModelRef, Note, NoteDraft, NoteStatus, ReasonCode, Settings, Source, SourceKind, MediaItem, ListQuery, Tip,
} from '../shared/types.ts'
import { MAX_SOURCES_PER_NOTE, MAX_UPLOAD_BYTES, TEXT_NOTE_MIN_WORDS, TIP_THRESHOLD } from '../shared/types.ts'
import type { AiModule, KnowledgeModule, LlmClient, Log, ReadersModule, ReaderDeps, Transcriber, ExternalTools, NoteDigest } from './contracts.ts'
import { SnError } from './contracts.ts'
import { Store, now, stripLinks, type JobRow } from './store.ts'
import { classifyUrl } from '../shared/url.ts'
import { countWords } from '../shared/words.ts'
import { detectLang } from '../shared/lang.ts'
import { translateSummary, translateTips } from './ai/translate.ts'

export const ACCEPTED_TYPES = ['PDF', 'DOCX', 'PPTX', 'XLSX', 'CSV', 'TXT', 'MD', 'HTML']
const MAX_IMAGES_PER_SOURCE = 20
const MAX_DESCRIBED_IMAGES = 10
const MAX_VIDEO_TRANSCRIPTS = 5
const IMAGE_MAX_BYTES = 20 * 1024 * 1024
const TEXT_NOTE_DEBOUNCE_MS = 20_000
const PROJECT_SCAN_EVERY_MS = 6 * 3600_000
const MAX_CARDS_PER_SCAN = 40
const MAX_NOTES_PER_PROJECT_CHANGE = 100

export class ApiError extends Error {
  status: number; code: string; data: Record<string, unknown> | null
  constructor(status: number, code: string, message?: string, data: Record<string, unknown> | null = null) { super(message ?? code); this.status = status; this.code = code; this.data = data }
}

export interface AppDeps {
  dataDir: string
  workers: number
  readers: ReadersModule
  ai: AiModule
  knowledge: KnowledgeModule
  log: Log
  version: string
  /** Fetch used by readers (tests inject fixture replay). */
  fetch: typeof fetch
}

type Listener = (type: string, data: unknown) => void
export class EventBus {
  private listeners = new Set<Listener>()
  on(l: Listener): () => void { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  emit(type: string, data: unknown): void { for (const l of [...this.listeners]) { try { l(type, data) } catch { /* listener gone */ } } }
  size(): number { return this.listeners.size }
}

export const localDay = (d = new Date()): string => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const nextMidnight = (): string => { const d = new Date(); d.setHours(24, 0, 5, 0); return d.toISOString() }
const reasonOf = (e: unknown): ReasonCode => (e instanceof SnError ? e.code : (e as { name?: string })?.name === 'AbortError' ? 'cancelled' : 'internal')

export class SmartNotesApp {
  readonly store: Store
  readonly bus = new EventBus()
  llm: LlmClient | null = null
  transcriber: Transcriber | null = null
  dispatchNote: ReturnType<typeof import('./workspace.ts').createDispatcher> | null = null
  workspaces: (() => { id: string; title: string; path: string }[]) | null = null
  tools: ExternalTools = { ytDlp: null, ffmpeg: null }
  /** Builds the local transcriber once ffmpeg is known (set by index.ts when speechToText is injected). */
  transcriberFactory: (() => Transcriber | null) | null = null
  toolsReady = false
  private busy = new Set<string>()
  private running = { fg: 0, bg: 0 }
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private wake: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private abort = new AbortController()
  private scanning: Promise<void> | null = null

  readonly d: AppDeps
  constructor(d: AppDeps) {
    this.d = d
    this.store = new Store(d.dataDir)
  }

  // ======================= lifecycle =======================
  async start(): Promise<void> {
    try { this.tools = await this.d.readers.findTools() } catch (e) { this.d.log.warn('findTools failed', String(e)) }
    this.toolsReady = true
    if (this.transcriberFactory && !this.transcriber) { try { this.transcriber = this.transcriberFactory() } catch (e) { this.d.log.warn('speech-to-text unavailable', String(e)) } }
    const n = this.store.recoverInterrupted()
    if (n) this.d.log.info('resumed ' + n + ' interrupted notes')
    this.housekeeping()
    this.every(24 * 3600_000, () => this.housekeeping())
    this.later(30_000, () => { void this.scanProjects() })
    this.every(PROJECT_SCAN_EVERY_MS, () => { void this.scanProjects() })
    this.kick()
  }
  stop(): void {
    this.stopped = true
    this.abort.abort()
    for (const t of this.timers) clearTimeout(t)
    this.timers.clear()
    if (this.wake) clearTimeout(this.wake)
    this.store.close()
  }
  private later(ms: number, fn: () => void): void { const t = setTimeout(() => { this.timers.delete(t); if (!this.stopped) fn() }, ms); t.unref?.(); this.timers.add(t) }
  private every(ms: number, fn: () => void): void { const t = setInterval(() => { if (!this.stopped) fn() }, ms); t.unref?.(); this.timers.add(t as unknown as ReturnType<typeof setTimeout>) }
  private housekeeping(): void {
    try {
      const purged = this.store.purgeExpiredTrash()
      const gc = this.store.gcBlobs()
      if (purged.length || gc) this.d.log.info('housekeeping: purged ' + purged.length + ' notes, ' + gc + ' files')
      if (purged.length) this.bus.emit('notes', {})
    } catch (e) { this.d.log.warn('housekeeping failed', String(e)) }
  }

  settings(): Settings { return this.store.settings() }
  /** Hooks for the LLM client (NFR-24 token cap, usage accounting, default model). */
  llmHooks() {
    return {
      beforeCall: (): void => { const cap = this.store.settings().dailyTokenCap; if (cap && this.store.usage(localDay()) >= cap) throw new SnError('token_cap') },
      onUsage: (tokens: number, _model?: ModelRef, _purpose?: string): void => { this.store.addUsage(localDay(), tokens) },
      defaultModel: (): ModelRef | null => this.store.settings().defaultModel,
    }
  }

  private emitNote(id: string): void {
    const n = this.store.getNote(id)
    if (n) this.bus.emit('note', { id, status: n.status, statusReason: n.statusReason, updatedAt: n.updatedAt })
  }
  private setStatus(id: string, s: NoteStatus, reason: ReasonCode | null = null): void { this.store.setStatus(id, s, reason); this.emitNote(id) }
  snapshot(): { unreadTips: number; statuses: { id: string; status: NoteStatus; statusReason: ReasonCode | null }[] } {
    return { unreadTips: this.store.unreadTips(), statuses: this.store.statuses() }
  }

  // ======================= queue =======================
  /** Schedules a pump on the next tick (NFR-11: a saved note starts within 5 s when a worker is free). */
  kick(): void {
    if (this.stopped) return
    if (this.wake) clearTimeout(this.wake)
    this.wake = setTimeout(() => { this.wake = null; this.pump() }, 0)
  }
  private pump(): void {
    if (this.stopped) return
    // Foreground lane: reading + summarizing, at most d.workers notes at a time (NFR-13), FIFO by job id (NFR-23).
    while (this.running.fg < this.d.workers) {
      const job = this.store.nextJob(['process'], this.busy)
      if (!job) break
      this.run(job, 'fg')
    }
    // Background lane: relations and tips, one at a time, after foreground work.
    while (this.running.bg < 1) {
      const job = this.store.nextJob(['relate', 'tips'], this.busy)
      if (!job) break
      this.run(job, 'bg')
    }
    const t = this.store.nextJobTime()
    if (t !== null && !this.wake) {
      const ms = Math.max(1000, Math.min(t - Date.now(), 3600_000))
      if (t > Date.now()) this.wake = setTimeout(() => { this.wake = null; this.pump() }, ms)
    }
  }
  private run(job: JobRow, lane: 'fg' | 'bg'): void {
    this.busy.add(job.note_id); this.running[lane]++
    const work = job.kind === 'process' ? this.process(job) : job.kind === 'relate' ? this.relate(job) : this.tipsFor(job)
    work.catch((e) => this.d.log.error('job ' + job.kind + ' failed', String((e as Error)?.stack ?? e)))
      .finally(() => { this.busy.delete(job.note_id); this.running[lane]--; this.kick() })
  }

  private readerDeps(tmpDir: string, timeoutMs: number): ReaderDeps {
    return { fetch: this.d.fetch, signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(timeoutMs)]), tmpDir, tools: this.tools, transcriber: this.transcriber, log: this.d.log }
  }

  /** process job: read pending sources, then summarize (REQ-04.1, 04.10, 06.1). */
  private async process(job: JobRow): Promise<void> {
    let note = this.store.getNote(job.note_id)
    if (!note || note.trashedAt) { this.done(job); return }
    const pending = note.sources.filter((s) => s.status === 'pending' || s.status === 'reading')
    if (pending.length) {
      this.setStatus(note.id, 'reading')
      for (const src of pending) await this.readOne(note, src)
      note = this.store.getNote(job.note_id)
      if (!note) { this.done(job); return }
    }
    const ready = note.sources.filter((s) => s.status === 'ready')
    const words = countWords(stripLinks(note.body) + ' ' + (note.checklist ?? []).map((c) => c.text).join(' '))
    if (note.sources.length && !ready.length) {
      const failed = note.sources.find((s) => s.status === 'failed')
      this.setStatus(note.id, 'failed', failed?.statusReason ?? 'internal')
      this.done(job); return
    }
    const textOnly = note.sources.length === 0
    if (textOnly && words < TEXT_NOTE_MIN_WORDS) { this.setStatus(note.id, note.summary ? 'ready' : 'idle'); this.done(job); return }
    const needSummary = !!job.force_summary || pending.length > 0 || !note.summary || textOnly
    if (!needSummary) { this.setStatus(note.id, 'ready'); this.done(job); return }
    if (!this.llm || !this.llm.available()) { this.setStatus(note.id, 'failed', 'llm_unavailable'); this.done(job); return }
    this.setStatus(note.id, 'summarizing')
    try {
      const summary = await this.d.ai.summarizeNote({
        noteId: note.id,
        note: { title: note.title, body: stripLinks(note.body), checklist: note.checklist, objective: note.objective, length: note.length, framework: note.framework, summaryLang: note.summaryLang, model: note.model },
        sources: ready.map((s) => ({ source: s, extract: this.store.extract(s.id) })),
      }, this.llm, { signal: this.abort.signal, log: this.d.log })
      if (!this.store.exists(note.id)) { this.done(job); return }
      if (!note.title.trim()) {
        const first = ready.find((s) => s.title)?.title
        if (first) this.store.updateNote(note.id, { title: first.slice(0, 200) }, false)
      }
      this.store.setSummary(note.id, summary)
      this.setStatus(note.id, 'ready')
      this.done(job)
      this.store.enqueue(note.id, 'relate')
      this.store.enqueue(note.id, 'tips')
      this.bus.emit('notes', {})
    } catch (e) {
      const code = reasonOf(e)
      if (code === 'token_cap') { this.setStatus(note.id, 'held', 'token_cap'); this.store.deferJob(job.id, nextMidnight(), false); return }
      if (code === 'cancelled' && this.stopped) return   // DSH is stopping: NFR-21 resumes it
      this.d.log.warn('summary failed for ' + note.id, String((e as Error)?.message ?? e))
      this.setStatus(note.id, 'failed', code === 'internal' ? 'llm_failed' : code)
      this.done(job)
    }
  }

  /** Reads one source and its post media (REQ-04.2..04.9, 04.17..04.21). Never throws. */
  private async readOne(note: Note, src: Source): Promise<void> {
    this.store.updateSource(src.id, { status: 'reading', statusReason: null })
    let tmp: string | null = null
    const videoish = src.kind === 'youtube' || src.kind === 'x' || src.kind === 'instagram'
    try {
      tmp = await mkdtemp(join(this.store.tmpDir, 'job-'))
      const deps = this.readerDeps(tmp, videoish ? 10 * 60_000 : 2 * 60_000)
      const file = src.file ? { path: this.store.blobPath(src.file.sha), name: src.file.name, mime: src.file.mime, size: src.file.size } : null
      const out = await this.d.readers.readSource({ kind: src.kind, url: src.url, file }, deps)
      const textForLang = out.text || (out.segments ?? []).map((s) => s.text).join(' ') || (out.pages ?? []).map((p) => p.text).join(' ')
      // media: save images now (CDN links expire), describe and transcribe below
      const media: MediaItem[] = []
      for (const m of out.media.slice(0, MAX_IMAGES_PER_SOURCE)) {
        const item: MediaItem = { kind: m.kind, url: m.url, sha: null, posterSha: null, width: m.width, height: m.height, description: null, visibleText: null,
          described: m.kind === 'image' ? 'pending' : 'n/a', transcript: null, transcriptOrigin: null }
        try {
          if (m.kind === 'image') item.sha = await this.saveRemote(m.url, tmp, IMAGE_MAX_BYTES, deps)
          else if (m.posterUrl) item.posterSha = await this.saveRemote(m.posterUrl, tmp, IMAGE_MAX_BYTES, deps)
        } catch (e) { this.d.log.warn('media download failed', String((e as Error)?.message ?? e)) }
        media.push(item)
      }
      let thumbnail: string | null = out.thumbnailUrl
      if (thumbnail && (src.kind === 'instagram' || src.kind === 'x')) {
        try { thumbnail = 'file?sha=' + await this.saveRemote(thumbnail, tmp, IMAGE_MAX_BYTES, deps) } catch { /* keep remote URL */ }
      }
      if (!thumbnail) { const img = media.find((m) => m.sha) ?? media.find((m) => m.posterSha); if (img) thumbnail = 'file?sha=' + (img.sha ?? img.posterSha) }
      const extract: Extract = { sourceId: src.id, text: out.text, pages: out.pages, segments: out.segments, truncated: out.truncated }
      this.store.setExtract(extract)
      this.store.updateSource(src.id, {
        title: out.title ?? src.title, author: out.author, siteName: out.siteName, publishedAt: out.publishedAt, durationS: out.durationS, thumbnail,
        lang: detectLang(textForLang), transcriptOrigin: out.transcriptOrigin, embed: out.embed ?? src.embed, media, status: 'ready', statusReason: null,
      })
      this.store.reindex(note.id)
      if (media.length) await this.processMedia(note, src.id, tmp)
    } catch (e) {
      const code = reasonOf(e)
      this.d.log.warn('read failed ' + (src.url ?? src.file?.name ?? src.id), String((e as Error)?.message ?? e))
      this.store.updateSource(src.id, { status: 'failed', statusReason: code === 'cancelled' && !this.stopped ? 'timeout' : code })
    } finally {
      if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /** Image descriptions (REQ-04.18/04.19) and video transcripts (REQ-04.20) of a post. */
  private async processMedia(note: Note, sourceId: string, tmp: string): Promise<void> {
    const src = this.store.source(sourceId); if (!src) return
    const media = src.media.map((m) => ({ ...m }))
    const model = this.llm?.resolve(note.model ?? this.store.settings().defaultModel) ?? null
    let vision = false
    try { vision = !!this.llm && this.llm.available() && await this.llm.supportsImages(model) } catch { vision = false }
    let described = 0
    for (const m of media) {
      if (m.kind !== 'image') continue
      if (!m.sha) { m.described = 'failed'; continue }
      if (!vision) { m.described = 'no_vision'; continue }
      if (described >= MAX_DESCRIBED_IMAGES) { m.described = 'failed'; continue }
      const meta = this.store.blobMeta(m.sha)
      if (!meta || !/^image\/(png|jpeg|webp|gif)$/.test(meta.mime)) { m.described = 'failed'; continue }
      try {
        const bytes = new Uint8Array(await readFile(this.store.blobPath(m.sha)))
        const r = await this.d.ai.describeImage({ bytes, mime: meta.mime as 'image/png' }, this.llm!, { model, lang: note.summaryLang, signal: this.abort.signal, log: this.d.log })
        m.description = r.description; m.visibleText = r.visibleText; m.described = 'yes'; described++
      } catch (e) {
        if (reasonOf(e) === 'token_cap') throw e
        m.described = reasonOf(e) === 'no_vision' ? 'no_vision' : 'failed'
      }
    }
    let transcribed = 0
    for (const m of media) {
      if (m.kind !== 'video' || transcribed >= MAX_VIDEO_TRANSCRIPTS) continue
      try {
        const r = await this.d.readers.transcribeMedia(m.url, this.readerDeps(tmp, 10 * 60_000))
        m.transcript = r.segments; m.transcriptOrigin = r.origin; transcribed++
      } catch { m.transcriptOrigin = 'missing' }
    }
    this.store.updateSource(sourceId, { media })
    this.store.reindex(note.id)
  }

  private async saveRemote(url: string, dir: string, maxBytes: number, deps: ReaderDeps): Promise<string> {
    const got = await this.d.readers.downloadMedia(url, dir, maxBytes, deps)
    const sha = await sha256File(got.path)
    this.store.putBlob(got.path, sha, got.mime, url.split('?')[0]!.split('/').pop() ?? 'media', got.size)
    return sha
  }

  private digest(id: string): NoteDigest | null {
    const r = this.store.digestRows([id])[0]
    if (!r?.summary) return null
    return { id: r.id, title: r.title, executive: r.summary.executive, keywords: r.summary.keywords ?? [], entities: r.summary.entities ?? [], labels: r.labels, lang: r.summaryLang }
  }

  /** relate job (REQ-10.1..10.3). */
  private async relate(job: JobRow): Promise<void> {
    try {
      const me = this.digest(job.note_id)
      if (!me || !this.llm?.available()) return
      const ids = this.store.relatedCandidates(me.id, [me.title, ...me.keywords, ...me.entities], 15)
      const cands = this.store.digestRows(ids).filter((r) => r.summary).map((r) => ({ id: r.id, title: r.title, executive: r.summary!.executive,
        keywords: r.summary!.keywords ?? [], entities: r.summary!.entities ?? [], labels: r.labels, lang: r.summaryLang }))
      if (!cands.length) return
      const rels = await this.d.knowledge.relateNote(me, cands, this.llm, { model: this.store.settings().defaultModel, signal: this.abort.signal, log: this.d.log })
      this.store.setRelations(me.id, rels)
      this.bus.emit('relations', { id: me.id })
    } catch (e) {
      if (reasonOf(e) === 'token_cap') { this.store.deferJob(job.id, nextMidnight(), false); return }
      this.d.log.warn('relations failed', String((e as Error)?.message ?? e))
    } finally { this.finishIfDue(job) }
  }

  /** tips job (REQ-11.5..11.8). */
  private async tipsFor(job: JobRow): Promise<void> {
    try {
      const me = this.digest(job.note_id)
      if (!me || !this.llm?.available()) return
      if (!this.store.projects().some((p) => p.card)) await this.scanProjects()
      const projects = this.store.projects().filter((p) => p.card).map((p) => ({ id: p.id, name: p.name, path: p.path, card: p.card! }))
      if (!projects.length) return
      const scored = await this.d.knowledge.scoreTips(me, projects, this.llm, { model: this.store.settings().defaultModel, signal: this.abort.signal, log: this.d.log })
      let added = 0
      for (const s of scored) {
        this.store.setRelevance(me.id, s.projectId, s.score)
        if (s.score >= TIP_THRESHOLD && this.store.addTip({ noteId: me.id, projectId: s.projectId, score: s.score, why: s.why, how: s.how })) added++
      }
      if (added) this.bus.emit('tips', { unread: this.store.unreadTips() })
    } catch (e) {
      if (reasonOf(e) === 'token_cap') { this.store.deferJob(job.id, nextMidnight(), false); return }
      this.d.log.warn('tips failed', String((e as Error)?.message ?? e))
    } finally { this.finishIfDue(job) }
  }
  /** Removes a finished job; a source added while it ran gets a fresh job (no lost work). */
  private done(job: JobRow): void {
    this.store.finishJob(job.id)
    const n = this.store.getNote(job.note_id)
    if (n && !n.trashedAt && n.sources.some((s) => s.status === 'pending')) { this.store.enqueue(n.id, 'process'); this.kick() }
  }
  private finishIfDue(job: JobRow): void {
    const cur = this.store.job(job.id)
    if (cur && (cur.not_before === null || Date.parse(cur.not_before) <= Date.now())) this.done(job)
  }

  // ======================= projects (REQ-11.1..11.4, 11.12) =======================
  scanProjects(): Promise<void> {
    if (this.scanning) return this.scanning
    this.scanning = this.doScan().catch((e) => this.d.log.warn('project scan failed', String((e as Error)?.message ?? e))).finally(() => { this.scanning = null })
    return this.scanning
  }
  private async doScan(): Promise<void> {
    if (!this.workspaces) return
    const ws = this.workspaces()
    const excluded = this.store.settings().excludedWorkspaces
    const scanned = await this.d.knowledge.scanProjects(ws, excluded, { signal: this.abort.signal, log: this.d.log })
    const changedIds: string[] = []
    for (const p of scanned) {
      const { files, contentHash, ...rest } = p
      const r = this.store.upsertProject(rest, contentHash, files.map((f) => f.rel))
      if (r.changed) changedIds.push(p.id)
    }
    this.store.markProjectsPresent(scanned.map((p) => p.id))
    let carded = 0
    if (this.llm?.available()) {
      for (const p of scanned) {
        if (this.stopped || carded >= MAX_CARDS_PER_SCAN) break
        const cur = this.store.projects().find((x) => x.id === p.id)
        if (cur?.card) continue
        try {
          const card = await this.d.knowledge.buildProjectCard(p, this.llm, { model: this.store.settings().defaultModel, signal: this.abort.signal, log: this.d.log })
          this.store.setProjectCard(p.id, card); carded++
        } catch (e) { if (reasonOf(e) === 'token_cap') break; this.d.log.warn('project card failed ' + p.path, String((e as Error)?.message ?? e)) }
      }
    }
    // REQ-11.12: a new or changed project re-scores the ready notes, at most once per project per day.
    const day = localDay()
    const due = changedIds.filter((id) => this.store.projects().find((x) => x.id === id)?.card && this.store.claimProjectTipsDay(id, day))
    if (due.length) { for (const id of this.store.readyNoteIds(MAX_NOTES_PER_PROJECT_CHANGE)) this.store.enqueue(id, 'tips'); this.kick() }
    this.bus.emit('projects', {})
  }

  // ======================= API =======================
  private defaults(): { length: Settings['defaultLength']; framework: Settings['defaultFramework']; summaryLang: string; model: ModelRef | null } {
    const s = this.store.settings()
    return { length: s.defaultLength, framework: s.defaultFramework, summaryLang: s.languageRule === 'auto' ? 'en' : s.languageRule, model: s.defaultModel }
  }

  /** Adds a URL source (REQ-03.1, 03.6, 03.11, 03.13, 03.14). */
  addUrl(noteId: string, raw: string, force: boolean): { source: Source } | { duplicate: { noteId: string; title: string } } {
    if (!this.store.exists(noteId)) throw new ApiError(404, 'not_found', 'note not found')
    const c = classifyUrl(String(raw ?? ''))
    if (!c) throw new ApiError(400, 'invalid_url', 'not an http(s) URL')
    if (this.store.sourceCount(noteId) >= MAX_SOURCES_PER_NOTE) throw new ApiError(400, 'too_many_sources', 'at most ' + MAX_SOURCES_PER_NOTE + ' sources', { max: MAX_SOURCES_PER_NOTE })
    if (!force) { const dup = this.store.duplicateOf(c.url, noteId); if (dup) return { duplicate: dup } }
    const source = this.store.addSource(noteId, blankSource(c.kind, c.url, null, c.embed))
    this.queueNote(noteId)
    return { source }
  }
  private queueNote(id: string, forceSummary = false): void {
    this.store.enqueue(id, 'process', { forceSummary })
    this.setStatus(id, 'queued')
    this.kick()
  }

  readonly api: { [K in ApiName]?: (body: any) => unknown } = {
    'version': () => ({ version: this.d.version }),
    'notes.list': (b: ListQuery) => this.store.list({ view: (['notes', 'archive', 'trash'].includes(b?.view) ? b.view : 'notes'), q: str(b?.q, 200), kinds: arr(b?.kinds) as SourceKind[], labels: arr(b?.labels), projectId: str(b?.projectId, 100) || undefined }),
    'notes.get': (b) => this.store.mustNote(id(b?.id)),
    'notes.content': (b) => this.store.mustNote(id(b?.id)).sources.map((s) => ({ sourceId: s.id, extract: this.store.extract(s.id) })),
    'notes.create': (b: NoteDraft & { urls?: string[] }) => {
      const note = this.store.createNote(b ?? {}, this.defaults())
      for (const u of arr(b?.urls).slice(0, MAX_SOURCES_PER_NOTE)) { try { this.addUrl(note.id, u, true) } catch { /* invalid URL stays out (REQ-03.6) */ } }
      this.afterTextEdit(note.id)
      this.bus.emit('notes', {})
      return this.store.mustNote(note.id)
    },
    'notes.startSession': async (b) => {
      const n = this.store.mustNote(id(b?.id))
      if (n.trashedAt || b.expectedRevision !== n.updatedAt) throw new ApiError(409, 'note_changed')
      if (!this.dispatchNote) throw new ApiError(503, 'workspace_unavailable')
      const { project, task, requestId, excerpt } = b
      if (![project, task, requestId].every(v => typeof v === 'string' && v.trim()) ||
          project.length > 200 || task.length > 8000 || !/^[a-z0-9-]{16,80}$/i.test(requestId)) throw new ApiError(400, 'bad_request')
      if (excerpt !== undefined && (typeof excerpt !== 'string' || !excerpt.trim() || !n.body.includes(excerpt))) throw new ApiError(409, 'note_changed')
      const {title, body, checklist, summary} = n
      const context = excerpt ?? JSON.stringify({title, body, checklist, summary}, (k,v) => ['svg','model','usage'].includes(k) ? undefined : v)
      return this.dispatchNote({project, task, requestId, context})
    },
    'notes.update': (b: { id: string; patch: NoteDraft; expectedRevision?: string }) => {
      const before = this.store.mustNote(id(b?.id))
      if (b.expectedRevision !== undefined && (before.trashedAt || before.updatedAt !== b.expectedRevision)) throw new ApiError(409, 'note_changed')
      const n = this.store.updateNote(before.id, b?.patch ?? {})
      if (b?.patch?.body !== undefined || b?.patch?.checklist !== undefined) this.afterTextEdit(n.id)
      this.bus.emit('notes', {})
      return this.store.mustNote(n.id)
    },
    'notes.archive': (b) => { const n = this.store.archive(id(b?.id), !!b?.archived); this.bus.emit('notes', {}); return n },
    'notes.trash': (b) => { const n = this.store.trash(id(b?.id)); this.bus.emit('notes', {}); this.bus.emit('tips', { unread: this.store.unreadTips() }); return n },
    'notes.restore': (b) => { const n = this.store.restore(id(b?.id)); this.bus.emit('notes', {}); return n },
    'notes.purge': (b) => { this.store.purge(id(b?.id)); this.bus.emit('notes', {}); return {} },
    'notes.translateSummary': async (b: { id: string; lang: string }) => {
      const n = this.store.mustNote(id(b?.id)); if (!n.summary) throw new ApiError(400, 'not_ready', 'summary not available')
      if (!this.llm?.available()) throw new ApiError(503, 'llm_unavailable', 'LLM unavailable')
      try { return await translateSummary(n.summary, str(b?.lang, 32), this.llm, { model: this.llm.resolve(this.store.settings().defaultModel), signal: this.abort.signal, log: this.d.log }) }
      catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(502, 'translation_failed', String((e as Error)?.message ?? e)) }
    },
    'notes.regenerate': (b: { id: string; patch?: NoteDraft }) => {
      const nid = id(b?.id); this.store.mustNote(nid)
      if (b?.patch) this.store.updateNote(nid, b.patch)
      this.queueNote(nid, true)
      return this.store.mustNote(nid)
    },
    'notes.titles': (b) => this.store.titles(str(b?.q, 100), str(b?.exclude, 100) || undefined),
    'sources.addUrl': (b) => this.addUrl(id(b?.noteId), str(b?.url, 4000), !!b?.force),
    'sources.remove': (b) => {
      const nid = this.store.removeSource(id(b?.id)); if (!nid) throw new ApiError(404, 'not_found')
      this.bus.emit('notes', {}); return this.store.mustNote(nid)
    },
    'sources.retry': (b) => {
      const n = this.store.mustNote(id(b?.noteId))
      const failed = n.sources.filter((s) => s.status === 'failed')
      for (const s of failed) this.store.updateSource(s.id, { status: 'pending', statusReason: null })
      this.queueNote(n.id, failed.length === 0)
      return this.store.mustNote(n.id)
    },
    'sources.paste': (b) => {
      const s = this.store.source(id(b?.id)); if (!s) throw new ApiError(404, 'not_found')
      const text = str(b?.text, 500_000).trim(); if (!text) throw new ApiError(400, 'bad_request', 'empty text')
      this.store.setExtract({ sourceId: s.id, text, pages: null, segments: null, truncated: false })
      this.store.updateSource(s.id, { status: 'ready', statusReason: null, pasted: true, lang: detectLang(text) })
      this.store.reindex(s.noteId)
      this.queueNote(s.noteId, true)
      return this.store.mustNote(s.noteId)
    },
    'labels.list': () => this.store.labels(),
    'graph': (b) => this.store.graph({ labels: arr(b?.labels), kinds: arr(b?.kinds) as SourceKind[], projectId: str(b?.projectId, 100) || undefined }),
    'relations.list': (b) => this.store.relations(id(b?.id)),
    'relations.reject': (b) => { this.store.rejectRelation(id(b?.noteId), id(b?.otherId)); this.bus.emit('relations', { id: b.noteId }); return {} },
    'tips.list': (b) => this.store.tips(b?.noteId ? id(b.noteId) : undefined),
    'tips.translate': async (b: { ids?: string[]; lang: string }) => {
      const all = this.store.tips(); const ids = new Set(arr(b?.ids).slice(0, 20).map(String)); const selected = all.filter((t) => ids.has(t.id))
      if (!selected.length) throw new ApiError(404, 'not_found')
      if (!this.llm?.available()) throw new ApiError(503, 'llm_unavailable', 'LLM unavailable')
      try { return await translateTips(selected, str(b?.lang, 32), this.llm, { model: this.llm.resolve(this.store.settings().defaultModel), signal: this.abort.signal, log: this.d.log }) }
      catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(502, 'translation_failed', String((e as Error)?.message ?? e)) }
    },
    'tips.mark': (b) => {
      const action = b?.action; if (!['read', 'useful', 'dismissed'].includes(action)) throw new ApiError(400, 'bad_request')
      const t = this.store.markTip(id(b?.id), action); if (!t) throw new ApiError(404, 'not_found')
      this.bus.emit('tips', { unread: this.store.unreadTips() }); return t as Tip
    },
    'projects.list': () => {
      const excluded = new Set(this.store.settings().excludedWorkspaces)
      const ws = (this.workspaces?.() ?? []).map((w) => ({ id: w.id, title: w.title, path: w.path, excluded: excluded.has(w.id) }))
      return { workspaces: ws, projects: this.store.projects().filter((p) => !excluded.has(p.workspaceId)) }
    },
    'projects.rescan': () => { void this.scanProjects(); return {} },
    'settings.get': () => this.store.settings(),
    'settings.update': (b) => {
      const before = this.store.settings().excludedWorkspaces.join('|')
      const s = this.store.updateSettings(b ?? {})
      if (s.excludedWorkspaces.join('|') !== before) void this.scanProjects()
      if (s.dailyTokenCap === null || this.store.usage(localDay()) < s.dailyTokenCap) this.releaseHeld()
      return s
    },
    'models.list': async () => this.llm ? await this.llm.catalog() : { dshDefault: null, groups: [] },
    'tools.status': () => ({ ytDlp: this.tools.ytDlp, ffmpeg: this.tools.ffmpeg, stt: !!this.transcriber, sttLanguages: this.transcriber?.languages ?? [], llm: !!this.llm?.available() }),
    'usage.today': () => ({ tokens: this.store.usage(localDay()), cap: this.store.settings().dailyTokenCap }),
  }

  /** REQ-04.15: a text-only note with >= 150 words is summarized once the user stops typing. */
  private afterTextEdit(noteId: string): void {
    const n = this.store.getNote(noteId); if (!n || n.sources.length) return
    const words = countWords(stripLinks(n.body) + ' ' + (n.checklist ?? []).map((c) => c.text).join(' '))
    if (words >= TEXT_NOTE_MIN_WORDS) { this.store.enqueue(noteId, 'process', { notBefore: new Date(Date.now() + TEXT_NOTE_DEBOUNCE_MS).toISOString(), forceSummary: true }); this.kick() }
  }
  /** Notes held by the token cap resume when the cap allows (settings change). */
  private releaseHeld(): void {
    for (const s of this.store.statuses().filter((x) => x.status === 'held')) { this.store.enqueue(s.id, 'process', { notBefore: null }); this.setStatus(s.id, 'queued') }
    this.kick()
  }

  async call(name: string, body: unknown): Promise<unknown> {
    const fn = this.api[name as ApiName]
    if (!fn) throw new ApiError(404, 'not_found', 'unknown route')
    return await fn(body)
  }

  // ======================= upload and files =======================
  /** REQ-03.2..03.5, 03.12, 03.14: raw body streamed to disk with a byte cap, sniffed, stored by sha256. */
  async upload(req: Request): Promise<Response> {
    const u = new URL(req.url)
    const noteId = u.searchParams.get('note') ?? ''
    const name = safeName(decodeURIComponent(req.headers.get('x-file-name') ?? 'file'))
    const fail = (status: number, code: string, message: string, data: Record<string, unknown> | null = null): Response =>
      Response.json({ ok: false, code, message, ...(data ? { data } : {}) }, { status, headers: { 'cache-control': 'no-store' } })
    const limits = { accepted: ACCEPTED_TYPES, maxBytes: MAX_UPLOAD_BYTES }
    if (!this.store.exists(noteId)) return fail(404, 'not_found', 'note not found')
    if (this.store.sourceCount(noteId) >= MAX_SOURCES_PER_NOTE) return fail(400, 'too_many_sources', 'too many sources', { max: MAX_SOURCES_PER_NOTE })
    const declared = Number(req.headers.get('content-length') ?? 0)
    if (declared > MAX_UPLOAD_BYTES) return fail(413, 'too_large', 'file too large', limits)
    if (!req.body) return fail(400, 'bad_request', 'empty body')
    const tmp = join(this.store.tmpDir, 'up-' + randomUUID())
    const hash = createHash('sha256'); const out = createWriteStream(tmp)
    let size = 0
    try {
      for await (const chunk of req.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.byteLength
        if (size > MAX_UPLOAD_BYTES) throw new ApiError(413, 'too_large')
        hash.update(chunk)
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
      }
      await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())))
      if (size === 0) throw new ApiError(400, 'bad_request', 'empty file')
      const sniff = await this.d.readers.sniffFile(tmp, name)
      if (!sniff.accepted) throw new ApiError(415, 'unsupported_type', 'type not accepted')
      const sha = hash.digest('hex')
      this.store.putBlob(tmp, sha, sniff.mime, name, size)
      const source = this.store.addSource(noteId, { ...blankSource('file', null, { sha, name, mime: sniff.mime, size }, null), title: name })
      this.queueNote(noteId)
      return Response.json({ ok: true, value: { source } }, { headers: { 'cache-control': 'no-store' } })
    } catch (e) {
      out.destroy(); await rm(tmp, { force: true }).catch(() => undefined)
      if (e instanceof ApiError) return fail(e.status, e.code, e.message, e.code === 'too_large' || e.code === 'unsupported_type' ? limits : null)
      return fail(500, 'internal', String((e as Error)?.message ?? e))
    }
  }

  async file(req: Request): Promise<Response> {
    const sha = new URL(req.url).searchParams.get('sha') ?? ''
    if (!/^[a-f0-9]{64}$/.test(sha)) return new Response('bad sha', { status: 400 })
    const meta = this.store.blobMeta(sha); if (!meta) return new Response('not found', { status: 404 })
    const path = this.store.blobPath(sha)
    const { size } = await stat(path)
    const headers: Record<string, string> = {
      'content-type': meta.mime, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes',
      'content-disposition': "inline; filename*=UTF-8''" + encodeURIComponent(meta.name || sha),
    }
    if (meta.mime === 'image/svg+xml' || meta.mime === 'text/html') headers['content-security-policy'] = "script-src 'none'; sandbox"
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
    if (range && size > 0) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + size } })
      return new Response(req.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream),
        { status: 206, headers: { ...headers, 'content-range': 'bytes ' + start + '-' + end + '/' + size, 'content-length': String(end - start + 1) } })
    }
    return new Response(req.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(path)) as unknown as ReadableStream), { headers: { ...headers, 'content-length': String(size) } })
  }

  /** Server-sent events: statuses, tip count, list changes. */
  events(req: Request): Response {
    const enc = new TextEncoder(); let off: (() => void) | undefined; let ping: ReturnType<typeof setInterval> | undefined
    const stream = new ReadableStream<Uint8Array>({
      start: (ctrl) => {
        const send = (type: string, data: unknown): void => { try { ctrl.enqueue(enc.encode('event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n')) } catch { /* closed */ } }
        send('hello', this.snapshot())
        off = this.bus.on(send)
        ping = setInterval(() => { try { ctrl.enqueue(enc.encode(': ping\n\n')) } catch { clearInterval(ping) } }, 15000)
        req.signal?.addEventListener('abort', () => { clearInterval(ping); off?.(); try { ctrl.close() } catch { /* closed */ } })
      },
      cancel: () => { clearInterval(ping); off?.() },
    })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
  }
}

export function blankSource(kind: SourceKind, url: string | null, file: Source['file'], embed: Source['embed']): Omit<Source, 'id' | 'noteId' | 'createdAt'> {
  return { kind, url, file, title: null, author: null, siteName: null, publishedAt: null, durationS: null, thumbnail: null, lang: null, status: 'pending', statusReason: null,
    transcriptOrigin: null, embed, media: [], pasted: false }
}
async function sha256File(path: string): Promise<string> {
  const h = createHash('sha256')
  for await (const c of createReadStream(path)) h.update(c as Buffer)
  return h.digest('hex')
}
function id(v: unknown): string { if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(v)) throw new ApiError(400, 'bad_request', 'bad id'); return v }
function str(v: unknown, max: number): string { return typeof v === 'string' ? v.slice(0, max) : '' }
function arr(v: unknown): string[] { return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [] }
function safeName(n: string): string { return n.replace(/[\u0000-\u001f/\\]/g, '_').slice(0, 200) || 'file' }
export { rename }
