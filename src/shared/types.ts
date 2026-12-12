/**
 * Shared domain types and the Host <-> Client API contract of dsh-smart-notes.
 * OWNER: lead. Other agents must not edit this file; ask the lead for changes (add your own types in your own files).
 * Spec: specs/001-smart-notes/spec.md. All values crossing the API are lossless JSON (no undefined, NaN, Infinity).
 */

// ---------- basic enums ----------
export type Length = 'short' | 'medium' | 'detailed'
export type Framework = 'auto' | 'cornell' | 'outline' | 'mindmap' | 'charting' | 'sentence' | 'boxing' | 'zettelkasten'
export type ConcreteFramework = Exclude<Framework, 'auto'>
export const FRAMEWORKS: Framework[] = ['auto', 'cornell', 'outline', 'mindmap', 'charting', 'sentence', 'boxing', 'zettelkasten']
/** Word range of the "Summary" section per length (REQ-06.4) and max visuals (REQ-07.4). */
export const LENGTH_RULES: Record<Length, { minWords: number; maxWords: number; maxVisuals: number }> = {
  short: { minWords: 150, maxWords: 300, maxVisuals: 0 },
  medium: { minWords: 400, maxWords: 800, maxVisuals: 2 },
  detailed: { minWords: 1200, maxWords: 2500, maxVisuals: 4 },
}
export const EXECUTIVE_MAX_WORDS = 80            // REQ-06.2
export const TEXT_NOTE_MIN_WORDS = 150           // REQ-04.15
export const MAX_SOURCES_PER_NOTE = 10           // REQ-03.14
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024 // REQ-03.5
export const TRASH_DAYS = 30                     // REQ-02.11
export const RELATION_THRESHOLD = 60             // REQ-10.1 (0..100)
export const MAX_RELATED = 5                     // REQ-10.1
export const TIP_THRESHOLD = 70                  // REQ-11.6 (0..100)

export type NoteColor = 'default' | 'coral' | 'peach' | 'sand' | 'mint' | 'sage' | 'fog' | 'storm' | 'dusk' | 'blossom' | 'clay' | 'chalk'
export const NOTE_COLORS: NoteColor[] = ['default', 'coral', 'peach', 'sand', 'mint', 'sage', 'fog', 'storm', 'dusk', 'blossom', 'clay', 'chalk']

/** Note processing status shown on the card (REQ-04.10). 'idle' = nothing to process (short text note). 'held' = waiting for the daily token cap (NFR-24). */
export type NoteStatus = 'idle' | 'queued' | 'reading' | 'summarizing' | 'ready' | 'failed' | 'held'
export type SourceKind = 'youtube' | 'x' | 'instagram' | 'article' | 'web' | 'file'
export type SourceStatus = 'pending' | 'reading' | 'ready' | 'failed'
export type TranscriptOrigin = 'manual' | 'auto' | 'translated' | 'local' | 'missing'

/**
 * Machine-readable failure reasons; the Client translates them (REQ-04.11). Readers may also return 'http_<status>'.
 */
export type ReasonCode =
  | 'timeout' | 'login_required' | 'not_found' | 'forbidden' | 'unsupported' | 'network' | 'too_large' | 'no_text'
  | 'llm_unavailable' | 'llm_failed' | 'token_cap' | 'no_vision' | 'no_transcript' | 'cancelled' | 'internal' | `http_${number}`

export interface ModelRef { provider: string; model: string }

// ---------- notes ----------
export interface ChecklistItem { id: string; text: string; done: boolean }

export interface Note {
  id: string
  title: string
  body: string                         // user text; may contain [[Title]] wikilinks (stored as [[id|Title]])
  checklist: ChecklistItem[] | null    // null = plain note (REQ-02.13)
  color: NoteColor
  pinned: boolean
  labels: string[]
  archivedAt: string | null            // ISO
  trashedAt: string | null             // ISO
  objective: string                    // REQ-03.7, '' = none
  length: Length
  framework: Framework
  summaryLang: string                  // BCP 47 ('en', 'pt-BR', 'zh-CN', ...)
  model: ModelRef | null               // null = settings default (REQ-03.15)
  status: NoteStatus
  statusReason: ReasonCode | null
  createdAt: string
  updatedAt: string
  sources: Source[]
  summary: Summary | null
}

/** Lightweight shape for the board (REQ-01.4, 01.5). */
export interface NoteCard {
  id: string; title: string; excerpt: string /* first lines of executive summary or body */
  color: NoteColor; pinned: boolean; labels: string[]; status: NoteStatus; statusReason: ReasonCode | null
  kinds: SourceKind[]; thumbnail: string | null /* absolute https URL or api file URL path 'file?sha=' */
  checklist: ChecklistItem[] | null
  archivedAt: string | null; trashedAt: string | null; updatedAt: string; createdAt: string
}

export interface FileRef { sha: string; name: string; mime: string; size: number }

export interface MediaItem {
  kind: 'image' | 'video'
  url: string                 // original remote URL
  sha: string | null          // saved copy (REQ-04.17) or null when not saved
  posterSha: string | null    // video poster saved copy
  width: number | null; height: number | null
  description: string | null  // REQ-04.18 (vision model)
  visibleText: string | null  // REQ-04.18
  described: 'pending' | 'yes' | 'no_vision' | 'failed' | 'n/a'
  transcript: Segment[] | null          // videos (REQ-04.20)
  transcriptOrigin: TranscriptOrigin | null
}

export interface Embed { provider: 'youtube' | 'x' | 'instagram'; id: string; url: string }

export interface Source {
  id: string
  noteId: string
  kind: SourceKind
  url: string | null
  file: FileRef | null
  title: string | null
  author: string | null
  siteName: string | null
  publishedAt: string | null
  durationS: number | null
  thumbnail: string | null        // https URL or 'file?sha=<sha>'
  lang: string | null             // detected BCP 47 (REQ-08.6)
  status: SourceStatus
  statusReason: ReasonCode | null
  transcriptOrigin: TranscriptOrigin | null   // REQ-04.22
  embed: Embed | null
  media: MediaItem[]                           // post media in original order (REQ-04.3, 04.4, 05.6)
  pasted: boolean                              // REQ-04.13
  createdAt: string
}

export interface Segment { startMs: number; endMs: number; text: string }
export interface PageText { page: number; text: string; noText: boolean }

/** Extracted content of one source (REQ-04). */
export interface Extract {
  sourceId: string
  text: string                    // main text (article body, post text/caption, file text, description)
  pages: PageText[] | null        // PDF/PPTX (slide = page)
  segments: Segment[] | null      // video transcript
  truncated: boolean
}

// ---------- summary (SummaryAgent output, validated on the Host; rendered by the Client) ----------
export type CiteLoc =
  | { kind: 'time'; ms: number }
  | { kind: 'page'; page: number }
  | { kind: 'section'; label: string }
  | { kind: 'media'; index: number }
  | { kind: 'body' }                 // the user's own note text
export interface Cite { sourceId: string | null; loc: CiteLoc }
export interface Cited { text: string; cites: Cite[] }
export interface OutlineItem { text: string; cites: Cite[]; children: OutlineItem[] }

export type FrameworkBody =
  | { kind: 'cornell'; rows: { cue: string; notes: Cited[] }[]; summary: string }
  | { kind: 'outline'; items: OutlineItem[] }
  | { kind: 'mindmap'; center: string; branches: { label: string; cites: Cite[]; children: { label: string; cites: Cite[] }[] }[] }
  | { kind: 'charting'; columns: string[]; rows: { label: string; cells: string[]; cites: Cite[] }[] }
  | { kind: 'sentence'; lines: Cited[] }
  | { kind: 'boxing'; boxes: { label: string; points: Cited[] }[] }
  | { kind: 'zettelkasten'; cards: { id: string; title: string; text: string; cites: Cite[]; links: string[] /* card ids */ }[] }

export type ChartType = 'bar' | 'horizontalBar' | 'line' | 'pie' | 'doughnut' | 'radar' | 'scatter'
export type Visual =
  | { kind: 'chart'; title: string; chartType: ChartType; labels: string[]; datasets: { label: string; data: number[] }[]; unit: string | null; cites: Cite[] }
  | { kind: 'diagram'; title: string; diagramType: string; svg: string /* sanitized on the Host */; alt: string
      fallback: { kind: 'list'; items: string[] } | { kind: 'table'; columns: string[]; rows: string[][] }; cites: Cite[] }

export interface Summary {
  version: 1
  lang: string
  length: Length
  framework: ConcreteFramework
  chosenByAuto: boolean                 // REQ-09.12
  executive: string                     // REQ-06.2 (<= 80 words)
  body: FrameworkBody                   // REQ-06.3
  objective: { relevant: boolean; points: Cited[]; note: string } | null   // REQ-06.5/06.6
  visuals: Visual[]                     // REQ-07
  keywords: string[]                    // used by relations and tips
  entities: string[]
  model: ModelRef
  usage: { inputTokens: number; outputTokens: number }
  createdAt: string
}

// ---------- relations, graph, projects, tips ----------
export interface Relation { noteId: string; otherId: string; otherTitle: string; score: number; reason: string; origin: 'agent' | 'link' | 'backlink' }
export interface GraphNode { id: string; title: string; kinds: SourceKind[]; labels: string[]; projectIds: string[]; color: NoteColor }
export interface GraphEdge { a: string; b: string; origin: 'link' | 'agent'; score: number | null; reason: string | null }
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }

export interface ProjectCard { purpose: string; stack: string[]; goals: string[]; keywords: string[] }
export interface Project {
  id: string                 // sha1 of realpath
  workspaceId: string
  workspaceTitle: string
  path: string
  name: string
  kind: 'workspace' | 'repo' | 'subproject'
  card: ProjectCard | null
  filesRead: string[]        // relative paths sent to the LLM (privacy, plan §9)
  scannedAt: string | null
}
export interface Tip {
  id: string; noteId: string; noteTitle: string; projectId: string; projectName: string; projectPath: string
  score: number; why: string; how: string
  createdAt: string; readAt: string | null; verdict: 'useful' | 'dismissed' | null
}

// ---------- settings and models ----------
export interface Settings {
  defaultLength: Length
  defaultFramework: Framework
  languageRule: 'auto' | string            // 'auto' = REQ-08.4 rule; otherwise a fixed BCP 47 tag
  excludedWorkspaces: string[]             // workspace ids (REQ-11.4)
  defaultModel: ModelRef | null            // null = DSH default model
  dailyTokenCap: number | null             // NFR-24
}
export const DEFAULT_SETTINGS: Settings = { defaultLength: 'medium', defaultFramework: 'auto', languageRule: 'auto', excludedWorkspaces: [], defaultModel: null, dailyTokenCap: null }

export interface ModelOption { provider: string; model: string; name: string; vision: boolean | 'unknown' }
export interface ModelCatalog { dshDefault: ModelRef | null; groups: { id: string; name: string; models: ModelOption[] }[] }

// ---------- API (RPC-style exact routes under /api/smart-notes/, POST JSON unless noted) ----------
export type ApiResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string }
export type BoardView = 'notes' | 'archive' | 'trash'
export interface ListQuery { view: BoardView; q?: string; kinds?: SourceKind[]; labels?: string[]; projectId?: string }
export interface NoteDraft {
  title?: string; body?: string; checklist?: ChecklistItem[] | null; color?: NoteColor; pinned?: boolean; labels?: string[]
  objective?: string; length?: Length; framework?: Framework; summaryLang?: string; model?: ModelRef | null
}
export interface NoteContent { sourceId: string; extract: Extract | null }
export interface DuplicateHit { noteId: string; title: string }

export interface Api {
  'version': { req: {}; res: { version: string } }                                  // GET
  'notes.list': { req: ListQuery; res: NoteCard[] }
  'notes.get': { req: { id: string }; res: Note }
  'notes.content': { req: { id: string }; res: NoteContent[] }                      // extracted text / transcripts
  'notes.create': { req: NoteDraft & { urls?: string[] }; res: Note }
  'notes.update': { req: { id: string; patch: NoteDraft; expectedRevision?: string }; res: Note }
  'notes.startSession': { req: { id: string; expectedRevision: string; project: string; task: string; requestId: string; excerpt?: string }; res: {sessionId: string; sent: boolean} }
  'notes.archive': { req: { id: string; archived: boolean }; res: Note }
  'notes.trash': { req: { id: string }; res: Note }
  'notes.restore': { req: { id: string }; res: Note }
  'notes.purge': { req: { id: string }; res: {} }
  'notes.regenerate': { req: { id: string; patch?: NoteDraft }; res: Note }
  'notes.translateSummary': { req: { id: string; lang: string }; res: Summary }
  'notes.titles': { req: { q: string; exclude?: string }; res: { id: string; title: string }[] }   // [[ autocomplete
  'sources.addUrl': { req: { noteId: string; url: string; force?: boolean }; res: { source: Source } | { duplicate: DuplicateHit } }
  'sources.remove': { req: { id: string }; res: Note }
  'sources.retry': { req: { noteId: string }; res: Note }
  'sources.paste': { req: { id: string; text: string }; res: Note }
  // 'upload' : POST raw body, query ?note=<id>, headers content-type + x-file-name (encodeURIComponent) -> ApiResult<{ source: Source }>
  // 'file'   : GET ?sha=<sha256> -> bytes (Range supported)
  // 'events' : GET SSE; events: 'hello' {unreadTips, statuses: {id,status,statusReason}[]}, 'note' {id,status,statusReason,updatedAt}, 'tips' {unread}, 'notes' {} (list changed)
  'labels.list': { req: {}; res: string[] }
  'graph': { req: { labels?: string[]; kinds?: SourceKind[]; projectId?: string }; res: Graph }
  'relations.list': { req: { id: string }; res: Relation[] }
  'relations.reject': { req: { noteId: string; otherId: string }; res: {} }
  'tips.list': { req: { noteId?: string }; res: Tip[] }
  'tips.mark': { req: { id: string; action: 'read' | 'useful' | 'dismissed' }; res: Tip }
  'tips.translate': { req: { ids?: string[]; lang: string }; res: Tip[] }
  'projects.list': { req: {}; res: { workspaces: { id: string; title: string; path: string; excluded: boolean }[]; projects: Project[] } }
  'projects.rescan': { req: {}; res: {} }
  'settings.get': { req: {}; res: Settings }
  'settings.update': { req: Partial<Settings>; res: Settings }
  'models.list': { req: {}; res: ModelCatalog }
  'tools.status': { req: {}; res: { ytDlp: string | null; ffmpeg: string | null; stt: boolean; sttLanguages: string[]; llm: boolean } }
  'usage.today': { req: {}; res: { tokens: number; cap: number | null } }
}
export type ApiName = keyof Api
