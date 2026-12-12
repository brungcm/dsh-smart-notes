/**
 * SmartNotesStore: notes, sources, extracts, summaries, blobs, links, relations, projects, tips, settings, jobs and usage
 * in one node:sqlite database (WAL) under the data folder, plus content-addressed blobs in files/ (REQ-02.3, NFR-17, NFR-20).
 * All methods are synchronous SQLite calls with bounded work.
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync, copyFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  BoardView, ChecklistItem, Extract, Framework, Graph, GraphEdge, Length, ListQuery, ModelRef, Note, NoteCard, NoteColor, NoteDraft,
  NoteStatus, Project, ProjectCard, ReasonCode, Relation, Settings, Source, SourceKind, Summary, Tip,
} from '../shared/types.ts'
import { DEFAULT_SETTINGS, NOTE_COLORS, FRAMEWORKS, MAX_RELATED, TRASH_DAYS } from '../shared/types.ts'

const SCHEMA_VERSION = 1
const MAX_INDEX_CHARS = 400_000
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/

export const now = (): string => new Date().toISOString()
const j = <T>(s: string | null | undefined, fallback: T): T => { if (s == null || s === '') return fallback; try { return JSON.parse(s) as T } catch { return fallback } }

interface NoteRow {
  id: string; title: string; body: string; checklist: string | null; color: string; pinned: number; labels: string; archived_at: string | null
  trashed_at: string | null; objective: string; length: string; framework: string; summary_lang: string; model: string | null
  status: string; status_reason: string | null; summary: string | null; created_at: string; updated_at: string
}
export interface JobRow { id: number; note_id: string; kind: JobKind; enqueued_at: string; attempts: number; not_before: string | null; force_summary: number }
export type JobKind = 'process' | 'relate' | 'tips'

const SCHEMA_V1 = `
  CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', checklist TEXT,
    color TEXT NOT NULL DEFAULT 'default', pinned INTEGER NOT NULL DEFAULT 0, labels TEXT NOT NULL DEFAULT '[]', archived_at TEXT, trashed_at TEXT,
    objective TEXT NOT NULL DEFAULT '', length TEXT NOT NULL DEFAULT 'medium', framework TEXT NOT NULL DEFAULT 'auto', summary_lang TEXT NOT NULL DEFAULT 'en',
    model TEXT, status TEXT NOT NULL DEFAULT 'idle', status_reason TEXT, summary TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS notes_board ON notes(trashed_at, archived_at, pinned, updated_at);
  CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
    kind TEXT NOT NULL, url TEXT, data TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS sources_note ON sources(note_id, pos);
  CREATE INDEX IF NOT EXISTS sources_url ON sources(url);
  CREATE TABLE IF NOT EXISTS extracts(source_id TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS blobs(sha TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS links(from_id TEXT NOT NULL, to_id TEXT NOT NULL, PRIMARY KEY(from_id, to_id));
  CREATE INDEX IF NOT EXISTS links_to ON links(to_id);
  CREATE TABLE IF NOT EXISTS relations(a TEXT NOT NULL, b TEXT NOT NULL, score INTEGER NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(a, b));
  CREATE INDEX IF NOT EXISTS relations_b ON relations(b);
  CREATE TABLE IF NOT EXISTS rejected_relations(a TEXT NOT NULL, b TEXT NOT NULL, PRIMARY KEY(a, b));
  CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL, content_hash TEXT, card TEXT, files_read TEXT NOT NULL DEFAULT '[]',
    scanned_at TEXT, carded_at TEXT, last_tips_day TEXT, present INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS project_relevance(note_id TEXT NOT NULL, project_id TEXT NOT NULL, score INTEGER NOT NULL, PRIMARY KEY(note_id, project_id));
  CREATE TABLE IF NOT EXISTS tips(id TEXT PRIMARY KEY, note_id TEXT NOT NULL, project_id TEXT NOT NULL, score INTEGER NOT NULL, why TEXT NOT NULL, how TEXT NOT NULL,
    created_at TEXT NOT NULL, read_at TEXT, verdict TEXT, UNIQUE(note_id, project_id));
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, note_id TEXT NOT NULL, kind TEXT NOT NULL, enqueued_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, not_before TEXT, force_summary INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS jobs_kind ON jobs(kind, id);
  CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY, tokens INTEGER NOT NULL);
  CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(note_id UNINDEXED, title, body, content, summary, tokenize='unicode61 remove_diacritics 2');
  CREATE VIRTUAL TABLE IF NOT EXISTS fts_cjk USING fts5(note_id UNINDEXED, text, tokenize='trigram remove_diacritics 1');
`

export class Store {
  readonly db: DatabaseSync
  readonly dir: string
  readonly filesDir: string
  readonly tmpDir: string

  constructor(dir: string) {
    this.dir = dir
    this.filesDir = join(dir, 'files')
    this.tmpDir = join(dir, 'tmp')
    mkdirSync(this.filesDir, { recursive: true })
    rmSync(this.tmpDir, { recursive: true, force: true })
    mkdirSync(this.tmpDir, { recursive: true })
    const file = join(dir, 'notes.db')
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    this.migrate(file)
  }

  close(): void { try { this.db.close() } catch { /* already closed */ } }

  private migrate(file: string): void {
    const v = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    if (v === SCHEMA_VERSION) return
    if (v > SCHEMA_VERSION) throw new Error('smart-notes database is newer than this plugin (' + v + ')')
    if (v > 0 && existsSync(file)) { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); copyFileSync(file, file + '.bak-v' + v + '-' + Date.now()) }
    if (v < 1) this.db.exec(SCHEMA_V1)
    this.db.exec('PRAGMA user_version = ' + SCHEMA_VERSION)
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const r = fn(); this.db.exec('COMMIT'); return r } catch (e) { try { this.db.exec('ROLLBACK') } catch { /* none */ } throw e }
  }

  // ---------------- settings ----------------
  settings(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    const s: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const r of rows) if (r.key in DEFAULT_SETTINGS) s[r.key] = j(r.value, null)
    return s as unknown as Settings
  }
  updateSettings(p: Partial<Settings>): Settings {
    const next: Settings = { ...this.settings() }
    if (p.defaultLength && ['short', 'medium', 'detailed'].includes(p.defaultLength)) next.defaultLength = p.defaultLength
    if (p.defaultFramework && FRAMEWORKS.includes(p.defaultFramework)) next.defaultFramework = p.defaultFramework
    if (typeof p.languageRule === 'string' && /^(auto|[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*)$/.test(p.languageRule)) next.languageRule = p.languageRule
    if (Array.isArray(p.excludedWorkspaces)) next.excludedWorkspaces = p.excludedWorkspaces.filter((x) => typeof x === 'string').slice(0, 500)
    if (p.defaultModel === null || isModelRef(p.defaultModel)) next.defaultModel = p.defaultModel ?? null
    if (p.dailyTokenCap === null || (typeof p.dailyTokenCap === 'number' && Number.isFinite(p.dailyTokenCap) && p.dailyTokenCap > 0)) next.dailyTokenCap = p.dailyTokenCap === null ? null : Math.round(p.dailyTokenCap)
    const st = this.db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    this.tx(() => { for (const [k, v] of Object.entries(next)) st.run(k, JSON.stringify(v)) })
    return next
  }

  // ---------------- notes ----------------
  createNote(d: NoteDraft, defaults: { length: Length; framework: Framework; summaryLang: string; model: ModelRef | null }): Note {
    const id = randomUUID(); const t = now()
    const n = sanitizeDraft(d)
    const model = n.model !== undefined ? n.model : defaults.model
    this.db.prepare('INSERT INTO notes(id, title, body, checklist, color, pinned, labels, objective, length, framework, summary_lang, model, status, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, n.title ?? '', n.body ?? '', n.checklist ? JSON.stringify(n.checklist) : null, n.color ?? 'default', n.pinned ? 1 : 0,
        JSON.stringify(n.labels ?? []), n.objective ?? '', n.length ?? defaults.length, n.framework ?? defaults.framework, n.summaryLang ?? defaults.summaryLang,
        model ? JSON.stringify(model) : null, 'idle', t, t)
    this.syncLinks(id, n.body ?? '')
    this.reindex(id)
    return this.mustNote(id)
  }

  updateNote(id: string, d: NoteDraft, touch = true): Note {
    const n = sanitizeDraft(d)
    const sets: string[] = []; const vals: (string | number | null)[] = []
    const set = (col: string, v: string | number | null): void => { sets.push(col + ' = ?'); vals.push(v) }
    if (n.title !== undefined) set('title', n.title)
    if (n.body !== undefined) set('body', n.body)
    if (n.checklist !== undefined) set('checklist', n.checklist ? JSON.stringify(n.checklist) : null)
    if (n.color !== undefined) set('color', n.color)
    if (n.pinned !== undefined) set('pinned', n.pinned ? 1 : 0)
    if (n.labels !== undefined) set('labels', JSON.stringify(n.labels))
    if (n.objective !== undefined) set('objective', n.objective)
    if (n.length !== undefined) set('length', n.length)
    if (n.framework !== undefined) set('framework', n.framework)
    if (n.summaryLang !== undefined) set('summary_lang', n.summaryLang)
    if (n.model !== undefined) set('model', n.model ? JSON.stringify(n.model) : null)
    if (touch && sets.length) set('updated_at', now())
    if (sets.length) this.db.prepare('UPDATE notes SET ' + sets.join(', ') + ' WHERE id = ?').run(...vals, id)
    if (n.body !== undefined) this.syncLinks(id, n.body)
    if (n.title !== undefined || n.body !== undefined || n.checklist !== undefined) this.reindex(id)
    return this.mustNote(id)
  }

  setStatus(id: string, status: NoteStatus, reason: ReasonCode | null = null): void {
    this.db.prepare('UPDATE notes SET status = ?, status_reason = ? WHERE id = ?').run(status, reason, id)
  }
  setSummary(id: string, s: Summary | null): void {
    this.db.prepare('UPDATE notes SET summary = ?, updated_at = ? WHERE id = ?').run(s ? JSON.stringify(s) : null, now(), id)
    this.reindex(id)
  }
  archive(id: string, archived: boolean): Note {
    this.db.prepare('UPDATE notes SET archived_at = ?, pinned = CASE WHEN ? THEN 0 ELSE pinned END, updated_at = ? WHERE id = ?').run(archived ? now() : null, archived ? 1 : 0, now(), id)
    return this.mustNote(id)
  }
  trash(id: string): Note { this.db.prepare('UPDATE notes SET trashed_at = ? WHERE id = ?').run(now(), id); return this.mustNote(id) }
  restore(id: string): Note { this.db.prepare('UPDATE notes SET trashed_at = NULL, updated_at = ? WHERE id = ?').run(now(), id); return this.mustNote(id) }
  purge(id: string): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM notes WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM links WHERE from_id = ? OR to_id = ?').run(id, id)
      this.db.prepare('DELETE FROM relations WHERE a = ? OR b = ?').run(id, id)
      this.db.prepare('DELETE FROM rejected_relations WHERE a = ? OR b = ?').run(id, id)
      this.db.prepare('DELETE FROM project_relevance WHERE note_id = ?').run(id)
      this.db.prepare('DELETE FROM tips WHERE note_id = ?').run(id)
      this.db.prepare('DELETE FROM jobs WHERE note_id = ?').run(id)
      this.db.prepare('DELETE FROM fts WHERE note_id = ?').run(id)
      this.db.prepare('DELETE FROM fts_cjk WHERE note_id = ?').run(id)
    })
  }
  /** REQ-02.11: notes in the trash for TRASH_DAYS days are deleted. Returns the purged ids. */
  purgeExpiredTrash(at = Date.now()): string[] {
    const cutoff = new Date(at - TRASH_DAYS * 86400_000).toISOString()
    const ids = (this.db.prepare('SELECT id FROM notes WHERE trashed_at IS NOT NULL AND trashed_at <= ?').all(cutoff) as { id: string }[]).map((r) => r.id)
    for (const id of ids) this.purge(id)
    return ids
  }

  getNote(id: string): Note | null {
    const r = this.db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as unknown as NoteRow | undefined
    return r ? this.rowToNote(r, this.sources(id)) : null
  }
  mustNote(id: string): Note { const n = this.getNote(id); if (!n) throw Object.assign(new Error('note not found'), { status: 404, code: 'not_found' }); return n }
  exists(id: string): boolean { return !!this.db.prepare('SELECT 1 FROM notes WHERE id = ?').get(id) }

  private rowToNote(r: NoteRow, sources: Source[]): Note {
    return {
      id: r.id, title: r.title, body: r.body, checklist: j<ChecklistItem[] | null>(r.checklist, null), color: (NOTE_COLORS.includes(r.color as NoteColor) ? r.color : 'default') as NoteColor,
      pinned: !!r.pinned, labels: j<string[]>(r.labels, []), archivedAt: r.archived_at, trashedAt: r.trashed_at, objective: r.objective,
      length: r.length as Length, framework: r.framework as Framework, summaryLang: r.summary_lang, model: j<ModelRef | null>(r.model, null),
      status: r.status as NoteStatus, statusReason: (r.status_reason as ReasonCode | null) ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
      sources, summary: j<Summary | null>(r.summary, null),
    }
  }

  /** Board, archive and trash (REQ-01.6, 02.7, 02.8, 02.9, 10.9 project filter). */
  list(q: ListQuery): NoteCard[] {
    const where: string[] = []; const vals: (string | number)[] = []
    const view: BoardView = q.view ?? 'notes'
    if (view === 'trash') where.push('n.trashed_at IS NOT NULL')
    else if (view === 'archive') where.push('n.trashed_at IS NULL AND n.archived_at IS NOT NULL')
    else where.push('n.trashed_at IS NULL AND n.archived_at IS NULL')
    const text = (q.q ?? '').trim()
    if (text) {
      const ids = this.searchIds(text, 2000)
      if (!ids.length) return []
      where.push('n.id IN (' + ids.map(() => '?').join(',') + ')'); vals.push(...ids)
    }
    if (q.projectId) { where.push('n.id IN (SELECT note_id FROM project_relevance WHERE project_id = ?)'); vals.push(q.projectId) }
    const order = view === 'trash' ? 'n.trashed_at DESC' : 'n.pinned DESC, n.updated_at DESC'
    const rows = this.db.prepare('SELECT n.* FROM notes n WHERE ' + where.join(' AND ') + ' ORDER BY ' + order + ' LIMIT 5000').all(...vals) as unknown as NoteRow[]
    const srcRows = this.db.prepare('SELECT note_id, kind, data FROM sources ORDER BY note_id, pos').all() as { note_id: string; kind: string; data: string }[]
    const byNote = new Map<string, { kind: SourceKind; thumb: string | null }[]>()
    for (const s of srcRows) {
      const d = j<Partial<Source>>(s.data, {})
      const img = d.media?.find((m) => m.kind === 'image' && m.sha)
      const thumb = d.thumbnail ?? (img?.sha ? 'file?sha=' + img.sha : null)
      const arr = byNote.get(s.note_id) ?? []; arr.push({ kind: s.kind as SourceKind, thumb }); byNote.set(s.note_id, arr)
    }
    let cards: NoteCard[] = rows.map((r) => {
      const srcs = byNote.get(r.id) ?? []
      const summary = j<Summary | null>(r.summary, null)
      return {
        id: r.id, title: r.title, excerpt: excerptOf(summary?.executive || r.body), color: r.color as NoteColor, pinned: !!r.pinned, labels: j<string[]>(r.labels, []),
        status: r.status as NoteStatus, statusReason: (r.status_reason as ReasonCode | null) ?? null, kinds: [...new Set(srcs.map((s) => s.kind))],
        thumbnail: srcs.find((s) => s.thumb)?.thumb ?? null, checklist: j<ChecklistItem[] | null>(r.checklist, null),
        archivedAt: r.archived_at, trashedAt: r.trashed_at, updatedAt: r.updated_at, createdAt: r.created_at,
      }
    })
    if (q.kinds?.length) cards = cards.filter((c) => q.kinds!.every((k) => c.kinds.includes(k)))
    if (q.labels?.length) cards = cards.filter((c) => q.labels!.every((l) => c.labels.includes(l)))
    return cards
  }

  labels(): string[] {
    const rows = this.db.prepare('SELECT DISTINCT value AS l FROM notes, json_each(notes.labels) WHERE notes.trashed_at IS NULL ORDER BY l COLLATE NOCASE').all() as { l: string }[]
    return rows.map((r) => r.l)
  }

  titles(q: string, exclude?: string): { id: string; title: string }[] {
    const like = '%' + escapeLike(q) + '%'
    return this.db.prepare("SELECT id, title FROM notes WHERE trashed_at IS NULL AND title <> '' AND title LIKE ? ESCAPE '\\' AND id <> ? ORDER BY updated_at DESC LIMIT 12")
      .all(like, exclude ?? '') as { id: string; title: string }[]
  }

  // ---------------- search (REQ-02.7, NFR-10) ----------------
  reindex(id: string): void {
    const r = this.db.prepare('SELECT title, body, checklist, summary FROM notes WHERE id = ?').get(id) as { title: string; body: string; checklist: string | null; summary: string | null } | undefined
    this.db.prepare('DELETE FROM fts WHERE note_id = ?').run(id)
    this.db.prepare('DELETE FROM fts_cjk WHERE note_id = ?').run(id)
    if (!r) return
    const checklist = j<ChecklistItem[] | null>(r.checklist, null)?.map((c) => c.text).join('\n') ?? ''
    const body = stripLinks(r.body) + (checklist ? '\n' + checklist : '')
    let content = ''
    const ex = this.db.prepare('SELECT e.data AS e, s.data AS s FROM sources s LEFT JOIN extracts e ON e.source_id = s.id WHERE s.note_id = ? ORDER BY s.pos').all(id) as { e: string | null; s: string }[]
    for (const row of ex) {
      const src = j<Partial<Source>>(row.s, {})
      const e = j<Extract | null>(row.e, null)
      content += '\n' + [src.title, src.author, src.siteName, e?.text, e?.segments?.map((x) => x.text).join(' '),
        ...(src.media ?? []).flatMap((m) => [m.description, m.visibleText, m.transcript?.map((x) => x.text).join(' ')])].filter(Boolean).join('\n')
      if (content.length > MAX_INDEX_CHARS) { content = content.slice(0, MAX_INDEX_CHARS); break }
    }
    const s = j<Summary | null>(r.summary, null)
    const summaryText = s ? [s.executive, JSON.stringify(s.body), (s.keywords ?? []).join(' '), (s.entities ?? []).join(' ')].join('\n') : ''
    this.db.prepare('INSERT INTO fts(note_id, title, body, content, summary) VALUES(?,?,?,?,?)').run(id, r.title, body, content, summaryText)
    const all = [r.title, body, content, summaryText].join('\n')
    if (CJK.test(all)) this.db.prepare('INSERT INTO fts_cjk(note_id, text) VALUES(?,?)').run(id, all.slice(0, MAX_INDEX_CHARS))
  }

  /** Note ids matching every word of q, ignoring case and accents; CJK by substring. */
  searchIds(q: string, limit = 200): string[] {
    const text = q.normalize('NFC').trim().slice(0, 200)
    if (!text) return []
    if (CJK.test(text)) {
      const parts = text.split(/\s+/).filter(Boolean)
      if (parts.some((p) => [...p].length < 3)) {
        const conds = parts.map(() => "text LIKE ? ESCAPE '\\'").join(' AND ')
        return (this.db.prepare('SELECT note_id FROM fts_cjk WHERE ' + conds + ' LIMIT ?').all(...parts.map((p) => '%' + escapeLike(p) + '%'), limit) as { note_id: string }[]).map((r) => r.note_id)
      }
      const expr = parts.map((p) => '"' + p.replace(/"/g, '""') + '"').join(' AND ')
      try { return (this.db.prepare('SELECT note_id FROM fts_cjk WHERE fts_cjk MATCH ? LIMIT ?').all(expr, limit) as { note_id: string }[]).map((r) => r.note_id) } catch { return [] }
    }
    const terms = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12)
    if (!terms.length) return []
    const expr = terms.map((t) => '"' + t.replace(/"/g, '""') + '"*').join(' AND ')
    try {
      return (this.db.prepare('SELECT note_id FROM fts WHERE fts MATCH ? ORDER BY bm25(fts, 0, 8, 4, 1, 2) LIMIT ?').all(expr, limit) as { note_id: string }[]).map((r) => r.note_id)
    } catch { return [] }
  }

  /** Candidate notes for relations (D16): OR over keywords/entities/title words, best BM25 first, rejected pairs excluded. */
  relatedCandidates(id: string, words: string[], limit = 15): string[] {
    const terms = [...new Set(words.flatMap((w) => w.split(/[^\p{L}\p{N}]+/u)).filter((w) => [...w].length >= 3).map((w) => w.toLowerCase()))].slice(0, 40)
    if (!terms.length) return []
    const expr = terms.map((t) => '"' + t.replace(/"/g, '""') + '"').join(' OR ')
    try {
      const rows = this.db.prepare('SELECT f.note_id FROM fts f JOIN notes n ON n.id = f.note_id WHERE fts MATCH ? AND f.note_id <> ? AND n.trashed_at IS NULL AND n.summary IS NOT NULL'
        + ' AND NOT EXISTS (SELECT 1 FROM rejected_relations r WHERE (r.a = ? AND r.b = f.note_id) OR (r.b = ? AND r.a = f.note_id))'
        + ' ORDER BY bm25(fts, 0, 6, 3, 1, 4) LIMIT ?').all(expr, id, id, id, limit) as { note_id: string }[]
      return rows.map((r) => r.note_id)
    } catch { return [] }
  }

  // ---------------- sources and extracts ----------------
  sources(noteId: string): Source[] {
    return (this.db.prepare('SELECT id, note_id, data, created_at FROM sources WHERE note_id = ? ORDER BY pos').all(noteId) as { id: string; note_id: string; data: string; created_at: string }[])
      .map((r) => ({ ...j<Source>(r.data, {} as Source), id: r.id, noteId: r.note_id, createdAt: r.created_at }))
  }
  source(id: string): Source | null {
    const r = this.db.prepare('SELECT id, note_id, data, created_at FROM sources WHERE id = ?').get(id) as { id: string; note_id: string; data: string; created_at: string } | undefined
    return r ? { ...j<Source>(r.data, {} as Source), id: r.id, noteId: r.note_id, createdAt: r.created_at } : null
  }
  sourceCount(noteId: string): number { return (this.db.prepare('SELECT COUNT(*) AS c FROM sources WHERE note_id = ?').get(noteId) as { c: number }).c }
  addSource(noteId: string, s: Omit<Source, 'id' | 'noteId' | 'createdAt'>): Source {
    const id = randomUUID(); const t = now()
    const pos = (this.db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS p FROM sources WHERE note_id = ?').get(noteId) as { p: number }).p
    this.db.prepare('INSERT INTO sources(id, note_id, pos, kind, url, data, created_at) VALUES(?,?,?,?,?,?,?)').run(id, noteId, pos, s.kind, s.url, JSON.stringify(s), t)
    this.touch(noteId)
    return this.source(id)!
  }
  updateSource(id: string, patch: Partial<Source>): Source {
    const cur = this.source(id); if (!cur) throw Object.assign(new Error('source not found'), { status: 404, code: 'not_found' })
    const { id: _i, noteId: _n, createdAt: _c, ...rest } = { ...cur, ...patch }
    this.db.prepare('UPDATE sources SET data = ?, kind = ?, url = ? WHERE id = ?').run(JSON.stringify(rest), rest.kind, rest.url, id)
    return this.source(id)!
  }
  removeSource(id: string): string | null {
    const s = this.source(id); if (!s) return null
    this.db.prepare('DELETE FROM sources WHERE id = ?').run(id)
    this.touch(s.noteId); this.reindex(s.noteId)
    return s.noteId
  }
  /** REQ-03.11: another live note already holding this URL. */
  duplicateOf(url: string, noteId: string): { noteId: string; title: string } | null {
    const r = this.db.prepare('SELECT n.id, n.title FROM sources s JOIN notes n ON n.id = s.note_id WHERE s.url = ? AND s.note_id <> ? AND n.trashed_at IS NULL LIMIT 1').get(url, noteId) as { id: string; title: string } | undefined
    return r ? { noteId: r.id, title: r.title } : null
  }
  setExtract(e: Extract): void {
    this.db.prepare('INSERT INTO extracts(source_id, data) VALUES(?, ?) ON CONFLICT(source_id) DO UPDATE SET data = excluded.data').run(e.sourceId, JSON.stringify(e))
  }
  extract(sourceId: string): Extract | null {
    const r = this.db.prepare('SELECT data FROM extracts WHERE source_id = ?').get(sourceId) as { data: string } | undefined
    return r ? j<Extract | null>(r.data, null) : null
  }
  touch(noteId: string): void { this.db.prepare('UPDATE notes SET updated_at = ? WHERE id = ?').run(now(), noteId) }

  // ---------------- blobs ----------------
  blobPath(sha: string): string { return join(this.filesDir, sha.slice(0, 2), sha) }
  /** Moves a finished temp file into the content-addressed store. */
  putBlob(tmpPath: string, sha: string, mime: string, name: string, size: number): void {
    const dest = this.blobPath(sha)
    mkdirSync(join(this.filesDir, sha.slice(0, 2)), { recursive: true })
    if (existsSync(dest)) rmSync(tmpPath, { force: true }); else renameSync(tmpPath, dest)
    this.db.prepare('INSERT INTO blobs(sha, name, mime, size, created_at) VALUES(?,?,?,?,?) ON CONFLICT(sha) DO NOTHING').run(sha, name, mime, size, now())
  }
  blobMeta(sha: string): { sha: string; name: string; mime: string; size: number } | null {
    const r = this.db.prepare('SELECT sha, name, mime, size FROM blobs WHERE sha = ?').get(sha) as { sha: string; name: string; mime: string; size: number } | undefined
    if (!r || !existsSync(this.blobPath(sha))) return null
    return r
  }
  /** Removes blobs no source references any more. */
  gcBlobs(): number {
    const used = new Set<string>()
    for (const r of this.db.prepare('SELECT data FROM sources').all() as { data: string }[]) {
      const s = j<Partial<Source>>(r.data, {})
      if (s.file?.sha) used.add(s.file.sha)
      for (const m of s.media ?? []) { if (m.sha) used.add(m.sha); if (m.posterSha) used.add(m.posterSha) }
      const t = /file\?sha=([a-f0-9]{64})/.exec(s.thumbnail ?? ''); if (t) used.add(t[1]!)
    }
    let n = 0
    for (const b of this.db.prepare('SELECT sha FROM blobs').all() as { sha: string }[]) {
      if (used.has(b.sha)) continue
      rmSync(this.blobPath(b.sha), { force: true }); this.db.prepare('DELETE FROM blobs WHERE sha = ?').run(b.sha); n++
    }
    return n
  }
  blobSize(sha: string): number { try { return statSync(this.blobPath(sha)).size } catch { return 0 } }

  // ---------------- links, relations, graph ----------------
  private syncLinks(id: string, body: string): void {
    const targets = new Set([...body.matchAll(/\[\[([0-9a-f-]{36})\|[^\]]*\]\]/g)].map((m) => m[1]!).filter((t) => t !== id))
    this.db.prepare('DELETE FROM links WHERE from_id = ?').run(id)
    const ins = this.db.prepare('INSERT OR IGNORE INTO links(from_id, to_id) VALUES(?, ?)')
    for (const t of targets) ins.run(id, t)
  }
  /** Stores agent relations computed for this note (pairs are symmetric, so REQ-10.3 shows them on both sides). */
  setRelations(id: string, rels: { otherId: string; score: number; reason: string }[]): void {
    this.tx(() => {
      const ins = this.db.prepare('INSERT INTO relations(a, b, score, reason, created_at) VALUES(?,?,?,?,?) ON CONFLICT(a, b) DO UPDATE SET score = excluded.score, reason = excluded.reason')
      for (const r of rels) {
        if (r.otherId === id || this.isRejected(id, r.otherId)) continue
        const [a, b] = id < r.otherId ? [id, r.otherId] : [r.otherId, id]
        ins.run(a, b, Math.round(r.score), r.reason, now())
      }
    })
  }
  isRejected(x: string, y: string): boolean { const [a, b] = x < y ? [x, y] : [y, x]; return !!this.db.prepare('SELECT 1 FROM rejected_relations WHERE a = ? AND b = ?').get(a, b) }
  /** REQ-10.10, 10.12. */
  rejectRelation(x: string, y: string): void {
    const [a, b] = x < y ? [x, y] : [y, x]
    this.tx(() => { this.db.prepare('DELETE FROM relations WHERE a = ? AND b = ?').run(a, b); this.db.prepare('INSERT OR IGNORE INTO rejected_relations(a, b) VALUES(?, ?)').run(a, b) })
  }
  relations(id: string): Relation[] {
    const agent = this.db.prepare('SELECT CASE WHEN r.a = ? THEN r.b ELSE r.a END AS other, n.title, r.score, r.reason FROM relations r'
      + ' JOIN notes n ON n.id = (CASE WHEN r.a = ? THEN r.b ELSE r.a END) WHERE (r.a = ? OR r.b = ?) AND n.trashed_at IS NULL ORDER BY r.score DESC LIMIT ?')
      .all(id, id, id, id, MAX_RELATED) as { other: string; title: string; score: number; reason: string }[]
    const out = this.db.prepare('SELECT l.to_id AS other, n.title FROM links l JOIN notes n ON n.id = l.to_id WHERE l.from_id = ? AND n.trashed_at IS NULL').all(id) as { other: string; title: string }[]
    const back = this.db.prepare('SELECT l.from_id AS other, n.title FROM links l JOIN notes n ON n.id = l.from_id WHERE l.to_id = ? AND n.trashed_at IS NULL').all(id) as { other: string; title: string }[]
    return [
      ...agent.map((r) => ({ noteId: id, otherId: r.other, otherTitle: r.title, score: r.score, reason: r.reason, origin: 'agent' as const })),
      ...out.map((r) => ({ noteId: id, otherId: r.other, otherTitle: r.title, score: 100, reason: '', origin: 'link' as const })),
      ...back.map((r) => ({ noteId: id, otherId: r.other, otherTitle: r.title, score: 100, reason: '', origin: 'backlink' as const })),
    ]
  }
  /** REQ-10.6..10.9. Agent edges limited to each note's top MAX_RELATED. */
  graph(f: { labels?: string[]; kinds?: SourceKind[]; projectId?: string }): Graph {
    let cards = this.list({ view: 'notes', ...(f.projectId ? { projectId: f.projectId } : {}) })
    if (f.kinds?.length) cards = cards.filter((c) => f.kinds!.some((k) => c.kinds.includes(k)))
    if (f.labels?.length) cards = cards.filter((c) => f.labels!.some((l) => c.labels.includes(l)))
    const ids = new Set(cards.map((c) => c.id))
    const proj = new Map<string, string[]>()
    for (const r of this.db.prepare('SELECT note_id, project_id FROM project_relevance').all() as { note_id: string; project_id: string }[]) {
      const a = proj.get(r.note_id) ?? []; a.push(r.project_id); proj.set(r.note_id, a)
    }
    const nodes = cards.slice(0, 1500).map((c) => ({ id: c.id, title: c.title, kinds: c.kinds, labels: c.labels, projectIds: proj.get(c.id) ?? [], color: c.color }))
    const edges: GraphEdge[] = []
    for (const l of this.db.prepare('SELECT from_id, to_id FROM links').all() as { from_id: string; to_id: string }[]) {
      if (ids.has(l.from_id) && ids.has(l.to_id)) edges.push({ a: l.from_id, b: l.to_id, origin: 'link', score: null, reason: null })
    }
    const perNote = new Map<string, number>()
    for (const r of this.db.prepare('SELECT a, b, score, reason FROM relations ORDER BY score DESC').all() as { a: string; b: string; score: number; reason: string }[]) {
      if (!ids.has(r.a) || !ids.has(r.b)) continue
      const ca = perNote.get(r.a) ?? 0; const cb = perNote.get(r.b) ?? 0
      if (ca >= MAX_RELATED && cb >= MAX_RELATED) continue
      perNote.set(r.a, ca + 1); perNote.set(r.b, cb + 1)
      edges.push({ a: r.a, b: r.b, origin: 'agent', score: r.score, reason: r.reason })
    }
    return { nodes, edges }
  }

  // ---------------- projects and tips ----------------
  upsertProject(p: Omit<Project, 'card' | 'filesRead' | 'scannedAt'>, contentHash: string, filesRead: string[]): { changed: boolean; isNew: boolean } {
    const cur = this.db.prepare('SELECT content_hash FROM projects WHERE id = ?').get(p.id) as { content_hash: string | null } | undefined
    const t = now()
    if (!cur) {
      this.db.prepare('INSERT INTO projects(id, data, content_hash, files_read, scanned_at, present) VALUES(?,?,?,?,?,1)').run(p.id, JSON.stringify(p), contentHash, JSON.stringify(filesRead), t)
      return { changed: true, isNew: true }
    }
    this.db.prepare('UPDATE projects SET data = ?, files_read = ?, scanned_at = ?, present = 1, content_hash = ? WHERE id = ?').run(JSON.stringify(p), JSON.stringify(filesRead), t, contentHash, p.id)
    if (cur.content_hash !== contentHash) this.db.prepare('UPDATE projects SET card = NULL WHERE id = ?').run(p.id)
    return { changed: cur.content_hash !== contentHash, isNew: false }
  }
  markProjectsPresent(presentIds: string[]): void {
    this.tx(() => {
      this.db.prepare('UPDATE projects SET present = 0').run()
      const st = this.db.prepare('UPDATE projects SET present = 1 WHERE id = ?')
      for (const id of presentIds) st.run(id)
    })
  }
  setProjectCard(id: string, card: ProjectCard | null): void { this.db.prepare('UPDATE projects SET card = ?, carded_at = ? WHERE id = ?').run(card ? JSON.stringify(card) : null, card ? now() : null, id) }
  projects(onlyPresent = true): Project[] {
    return (this.db.prepare('SELECT data, card, files_read, scanned_at FROM projects' + (onlyPresent ? ' WHERE present = 1' : '')).all() as { data: string; card: string | null; files_read: string; scanned_at: string | null }[])
      .map((r) => ({ ...j<Project>(r.data, {} as Project), card: j<ProjectCard | null>(r.card, null), filesRead: j<string[]>(r.files_read, []), scannedAt: r.scanned_at }))
  }
  /** REQ-11.12: at most once per project per day. Returns true when the caller may run it now (and records today). */
  claimProjectTipsDay(id: string, day: string): boolean {
    const r = this.db.prepare('SELECT last_tips_day FROM projects WHERE id = ?').get(id) as { last_tips_day: string | null } | undefined
    if (!r || r.last_tips_day === day) return false
    this.db.prepare('UPDATE projects SET last_tips_day = ? WHERE id = ?').run(day, id)
    return true
  }
  setRelevance(noteId: string, projectId: string, score: number): void {
    this.db.prepare('INSERT INTO project_relevance(note_id, project_id, score) VALUES(?,?,?) ON CONFLICT(note_id, project_id) DO UPDATE SET score = excluded.score').run(noteId, projectId, Math.round(score))
  }
  /** REQ-11.6/11.8: inserts a tip unless one exists for the same note and project. Returns true when added. */
  addTip(t: { noteId: string; projectId: string; score: number; why: string; how: string }): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO tips(id, note_id, project_id, score, why, how, created_at) VALUES(?,?,?,?,?,?,?)').run(randomUUID(), t.noteId, t.projectId, Math.round(t.score), t.why, t.how, now())
    return Number(r.changes) > 0
  }
  tips(noteId?: string): Tip[] {
    const rows = this.db.prepare('SELECT t.*, n.title AS note_title, p.data AS pdata FROM tips t JOIN notes n ON n.id = t.note_id LEFT JOIN projects p ON p.id = t.project_id'
      + ' WHERE n.trashed_at IS NULL' + (noteId ? ' AND t.note_id = ?' : '') + ' ORDER BY (t.read_at IS NULL) DESC, t.created_at DESC LIMIT 500').all(...(noteId ? [noteId] : [])) as Record<string, string | number | null>[]
    return rows.map((r) => {
      const p = j<Partial<Project>>(r.pdata as string, {})
      return { id: String(r.id), noteId: String(r.note_id), noteTitle: String(r.note_title ?? ''), projectId: String(r.project_id), projectName: p.name ?? '', projectPath: p.path ?? '',
        score: Number(r.score), why: String(r.why), how: String(r.how), createdAt: String(r.created_at), readAt: (r.read_at as string | null) ?? null, verdict: (r.verdict as Tip['verdict']) ?? null }
    })
  }
  /** REQ-11.10, 11.14. */
  markTip(id: string, action: 'read' | 'useful' | 'dismissed'): Tip | null {
    const t = now()
    if (action === 'read') this.db.prepare('UPDATE tips SET read_at = COALESCE(read_at, ?) WHERE id = ?').run(t, id)
    else this.db.prepare('UPDATE tips SET verdict = ?, read_at = COALESCE(read_at, ?) WHERE id = ?').run(action, t, id)
    const noteId = (this.db.prepare('SELECT note_id FROM tips WHERE id = ?').get(id) as { note_id: string } | undefined)?.note_id
    return noteId ? this.tips(noteId).find((x) => x.id === id) ?? null : null
  }
  unreadTips(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM tips t JOIN notes n ON n.id = t.note_id WHERE t.read_at IS NULL AND t.verdict IS NULL AND n.trashed_at IS NULL').get() as { c: number }).c
  }

  // ---------------- jobs (persistent queue, NFR-13/21/23) ----------------
  enqueue(noteId: string, kind: JobKind, opts: { notBefore?: string | null; forceSummary?: boolean } = {}): void {
    const existing = this.db.prepare('SELECT id, force_summary FROM jobs WHERE note_id = ? AND kind = ?').get(noteId, kind) as { id: number; force_summary: number } | undefined
    if (existing) {
      this.db.prepare('UPDATE jobs SET not_before = ?, force_summary = ? WHERE id = ?').run(opts.notBefore ?? null, existing.force_summary || opts.forceSummary ? 1 : 0, existing.id)
      return
    }
    this.db.prepare('INSERT INTO jobs(note_id, kind, enqueued_at, not_before, force_summary) VALUES(?,?,?,?,?)').run(noteId, kind, now(), opts.notBefore ?? null, opts.forceSummary ? 1 : 0)
  }
  hasJob(noteId: string, kind: JobKind): boolean { return !!this.db.prepare('SELECT 1 FROM jobs WHERE note_id = ? AND kind = ?').get(noteId, kind) }
  /** Oldest runnable job of these kinds whose note is not busy. */
  nextJob(kinds: JobKind[], busy: Set<string>, at = now()): JobRow | null {
    const rows = this.db.prepare('SELECT * FROM jobs WHERE kind IN (' + kinds.map(() => '?').join(',') + ') AND (not_before IS NULL OR not_before <= ?) ORDER BY id LIMIT 100').all(...kinds, at) as unknown as JobRow[]
    return rows.find((r) => !busy.has(r.note_id)) ?? null
  }
  job(id: number): JobRow | null { return (this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as unknown as JobRow | undefined) ?? null }
  finishJob(id: number): void { this.db.prepare('DELETE FROM jobs WHERE id = ?').run(id) }
  deferJob(id: number, notBefore: string, attempt = true): void { this.db.prepare('UPDATE jobs SET not_before = ?, attempts = attempts + ? WHERE id = ?').run(notBefore, attempt ? 1 : 0, id) }
  nextJobTime(): number | null {
    const r = this.db.prepare('SELECT MIN(not_before) AS t FROM jobs WHERE not_before IS NOT NULL').get() as { t: string | null }
    return r.t ? Date.parse(r.t) : null
  }
  /** NFR-21: notes left mid-processing get their job back (order kept by job id / update time). */
  recoverInterrupted(): number {
    const rows = this.db.prepare("SELECT id FROM notes WHERE status IN ('queued','reading','summarizing') AND id NOT IN (SELECT note_id FROM jobs WHERE kind = 'process') ORDER BY updated_at").all() as { id: string }[]
    for (const r of rows) this.enqueue(r.id, 'process')
    this.db.prepare("UPDATE notes SET status = 'queued' WHERE status IN ('reading','summarizing')").run()
    return rows.length
  }
  statuses(): { id: string; status: NoteStatus; statusReason: ReasonCode | null }[] {
    return (this.db.prepare("SELECT id, status, status_reason FROM notes WHERE status NOT IN ('idle','ready') AND trashed_at IS NULL").all() as { id: string; status: string; status_reason: string | null }[])
      .map((r) => ({ id: r.id, status: r.status as NoteStatus, statusReason: (r.status_reason as ReasonCode | null) ?? null }))
  }

  // ---------------- usage (NFR-24) ----------------
  addUsage(day: string, tokens: number): void {
    if (!(tokens > 0)) return
    this.db.prepare('INSERT INTO usage(day, tokens) VALUES(?, ?) ON CONFLICT(day) DO UPDATE SET tokens = tokens + excluded.tokens').run(day, Math.round(tokens))
  }
  usage(day: string): number { return (this.db.prepare('SELECT tokens FROM usage WHERE day = ?').get(day) as { tokens: number } | undefined)?.tokens ?? 0 }

  digestRows(ids: string[]): { id: string; title: string; summary: Summary | null; labels: string[]; summaryLang: string }[] {
    if (!ids.length) return []
    return (this.db.prepare('SELECT id, title, summary, labels, summary_lang FROM notes WHERE id IN (' + ids.map(() => '?').join(',') + ')').all(...ids) as { id: string; title: string; summary: string | null; labels: string; summary_lang: string }[])
      .map((r) => ({ id: r.id, title: r.title, summary: j<Summary | null>(r.summary, null), labels: j<string[]>(r.labels, []), summaryLang: r.summary_lang }))
  }
  readyNoteIds(limit: number): string[] {
    return (this.db.prepare('SELECT id FROM notes WHERE summary IS NOT NULL AND trashed_at IS NULL ORDER BY updated_at DESC LIMIT ?').all(limit) as { id: string }[]).map((r) => r.id)
  }
}

export function isModelRef(v: unknown): v is ModelRef {
  return !!v && typeof v === 'object' && typeof (v as ModelRef).provider === 'string' && typeof (v as ModelRef).model === 'string'
    && (v as ModelRef).provider.length > 0 && (v as ModelRef).provider.length <= 100 && (v as ModelRef).model.length > 0 && (v as ModelRef).model.length <= 200
}

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
/** Validates a draft coming from the Client; unknown or invalid fields are dropped. */
export function sanitizeDraft(d: NoteDraft): NoteDraft {
  const o: NoteDraft = {}
  if (!d || typeof d !== 'object') return o
  const t = str(d.title, 500); if (t !== undefined) o.title = t
  const b = str(d.body, 200_000); if (b !== undefined) o.body = b
  if (d.checklist === null) o.checklist = null
  else if (Array.isArray(d.checklist)) o.checklist = d.checklist.slice(0, 500).filter((c) => c && typeof c.text === 'string')
    .map((c) => ({ id: typeof c.id === 'string' && c.id ? c.id.slice(0, 64) : randomUUID(), text: c.text.slice(0, 2000), done: !!c.done }))
  if (typeof d.color === 'string' && NOTE_COLORS.includes(d.color)) o.color = d.color
  if (typeof d.pinned === 'boolean') o.pinned = d.pinned
  if (Array.isArray(d.labels)) o.labels = [...new Set(d.labels.filter((l): l is string => typeof l === 'string').map((l) => l.trim().slice(0, 60)).filter(Boolean))].slice(0, 30)
  const ob = str(d.objective, 2000); if (ob !== undefined) o.objective = ob
  if (d.length && ['short', 'medium', 'detailed'].includes(d.length)) o.length = d.length
  if (d.framework && FRAMEWORKS.includes(d.framework)) o.framework = d.framework
  if (typeof d.summaryLang === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(d.summaryLang)) o.summaryLang = d.summaryLang
  if (d.model === null) o.model = null
  else if (isModelRef(d.model)) o.model = { provider: d.model.provider, model: d.model.model }
  return o
}

export function stripLinks(s: string): string { return (s ?? '').replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, '$1') }
function escapeLike(s: string): string { return s.replace(/[\\%_]/g, (m) => '\\' + m) }
function excerptOf(s: string): string {
  const t = stripLinks(s).trim()
  return t.length > 420 ? t.slice(0, 420).replace(/\s+\S*$/, '') + '…' : t
}
