/**
 * Contracts between Host modules. OWNER: lead (do not edit; ask the lead).
 *   src/host/readers/**   -> readers agent   (content extraction, media download, transcription)
 *   src/host/ai/**        -> ai agent        (LLM client, summaries, vision, SVG sanitizer)
 *   src/host/knowledge/** -> knowledge agent (relations, project index, tips)
 *   src/host/{index,store,queue,routes,events,...}.ts -> lead (orchestration)
 * Each module exports exactly the functions named here from its index.ts, plus anything else it needs internally.
 */
import type {
  Embed, Extract, Framework, Length, ModelCatalog, ModelRef, Note, PageText, ProjectCard, ReasonCode, Segment,
  Source, SourceKind, Summary, TranscriptOrigin,
} from '../shared/types.ts'

export interface Log { info(msg: string, data?: unknown): void; warn(msg: string, data?: unknown): void; error(msg: string, data?: unknown): void }

/** Error with a machine-readable reason shown to the user (REQ-04.11). Throw it from any module. */
export class SnError extends Error {
  code: ReasonCode
  constructor(code: ReasonCode, message?: string) { super(message ?? code); this.code = code; this.name = 'SnError' }
}

// ======================= LLM (ai agent implements createLlmClient in src/host/ai/llm.ts) =======================
export interface LlmImage { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; name?: string }
export interface LlmCallOptions {
  model: ModelRef | null          // null = settings default, then DSH default
  system: string
  text: string
  images?: LlmImage[]
  maxTokens: number
  timeoutMs: number
  signal?: AbortSignal
  purpose: 'summary' | 'summary-part' | 'framework' | 'vision' | 'relation' | 'project-card' | 'tips'
}
export interface LlmCallResult { text: string; usage: { inputTokens: number; outputTokens: number }; route: ModelRef; truncated: boolean }
export interface LlmClient {
  /** false when ctx.llm / agentDefaultModel are missing. */
  available(): boolean
  /** Retries retryable provider failures (provider retry policy); throws SnError('llm_failed' | 'llm_unavailable' | 'token_cap' | 'cancelled'). */
  call(o: LlmCallOptions): Promise<LlmCallResult>
  catalog(): Promise<ModelCatalog>
  /** Effective model for a note: note model if still listed, else settings default, else DSH default. */
  resolve(model: ModelRef | null): ModelRef | null
  supportsImages(model: ModelRef | null): Promise<boolean>
  contextWindow(model: ModelRef | null): Promise<number | null>
}
export interface LlmHooks {
  /** Called before every provider call; throws SnError('token_cap') when the daily cap is reached (NFR-24). */
  beforeCall(): void
  /** Called with the usage of every finished call (token accounting). */
  onUsage(tokens: number, model: ModelRef, purpose: LlmCallOptions['purpose']): void
  /** Settings default model (REQ-12.1); null = DSH default. */
  defaultModel(): ModelRef | null
}
/** ctx is the Host plugin context (ctx.llm, ctx.agentDefaultModel, ctx.attachments may be missing). */
export type CreateLlmClient = (ctx: any, hooks: LlmHooks, log: Log) => LlmClient

// ======================= READERS (readers agent, src/host/readers/index.ts) =======================
export interface ExternalTools { ytDlp: string | null; ffmpeg: string | null }
/** Local speech-to-text wrapper built on ctx.speechToText (chunked; returns timestamped segments). */
export interface Transcriber {
  languages: string[]                                   // e.g. ['auto','zh','en','yue','ja','ko']
  transcribeFile(path: string, lang: string | null, signal: AbortSignal): Promise<Segment[]>
}
export interface ReaderDeps {
  fetch: typeof fetch           // injected so tests can replay fixtures and NFR-18 can audit destinations
  signal: AbortSignal
  tmpDir: string                // scratch dir for this job (lead removes it afterwards)
  tools: ExternalTools
  transcriber: Transcriber | null
  log: Log
}
export interface ReadInput {
  kind: SourceKind
  url: string | null
  file: { path: string; name: string; mime: string; size: number } | null
}
export interface RemoteMedia { kind: 'image' | 'video'; url: string; posterUrl: string | null; width: number | null; height: number | null }
export interface ReadOutput {
  title: string | null; author: string | null; siteName: string | null; publishedAt: string | null
  durationS: number | null; thumbnailUrl: string | null
  text: string
  pages: PageText[] | null
  segments: Segment[] | null
  transcriptOrigin: TranscriptOrigin | null     // REQ-04.21/04.22 (YouTube cascade incl. local STT)
  media: RemoteMedia[]                          // post media in original order; the lead downloads/describes/transcribes them
  embed: Embed | null
  truncated: boolean
}
export interface ReadersModule {
  /** Never throws for valid http(s) URLs; returns null for anything else (REQ-03.6). Pure; also used by the Client (src/shared/url.ts). */
  classifyUrl(raw: string): { kind: SourceKind; url: string; embed: Embed | null } | null
  /** Main entry (REQ-04.2..04.9, 04.21). Throws SnError with a ReasonCode. Must respect deps.signal and the per-kind timeouts of NFR-08 itself. */
  readSource(input: ReadInput, deps: ReaderDeps): Promise<ReadOutput>
  /** Download one remote media file (image or video) to dir, enforcing maxBytes and checking the real type. */
  downloadMedia(url: string, dir: string, maxBytes: number, deps: ReaderDeps): Promise<{ path: string; mime: string; size: number }>
  /** Transcript of a post video by URL (X/Instagram media or page URL): platform captions if any, else local STT (REQ-04.20). */
  transcribeMedia(url: string, deps: ReaderDeps): Promise<{ segments: Segment[]; origin: TranscriptOrigin }>
  /** Sniff the real type of an uploaded file (magic bytes + name) and say whether it is accepted (REQ-03.3/03.4). */
  sniffFile(path: string, name: string): Promise<{ mime: string; accepted: boolean }>
  /** Locate yt-dlp and ffmpeg (PATH, /opt/homebrew/bin, /usr/local/bin). */
  findTools(): Promise<ExternalTools>
  createTranscriber(ctx: any, tools: ExternalTools, log: Log): Transcriber | null
}

// ======================= AI (ai agent, src/host/ai/index.ts) =======================
export interface SummarizeInput {
  noteId: string
  note: Pick<Note, 'title' | 'body' | 'checklist' | 'objective' | 'length' | 'framework' | 'summaryLang' | 'model'>
  sources: { source: Source; extract: Extract | null }[]
}
export interface AiModule {
  createLlmClient: CreateLlmClient
  /** REQ-06, 07, 09. Validates and repairs; never returns an invalid Summary. Throws SnError. */
  summarizeNote(input: SummarizeInput, llm: LlmClient, opts: { signal: AbortSignal; log: Log }): Promise<Summary>
  /** REQ-04.18. Throws SnError('no_vision') when the model cannot read images. */
  describeImage(img: LlmImage, llm: LlmClient, opts: { model: ModelRef | null; lang: string; signal: AbortSignal; log: Log }): Promise<{ description: string; visibleText: string }>
  /** NFR-16: allowlist sanitizer; null when nothing safe remains. */
  sanitizeSvg(svg: string): string | null
}

// ======================= KNOWLEDGE (knowledge agent, src/host/knowledge/index.ts) =======================
export interface NoteDigest { id: string; title: string; executive: string; keywords: string[]; entities: string[]; labels: string[]; lang: string }
export interface ScannedProject {
  id: string; workspaceId: string; workspaceTitle: string; path: string; name: string; kind: 'workspace' | 'repo' | 'subproject'
  files: { rel: string; text: string }[]      // allowlisted, secret-free, <= 64 KB total (REQ-11.2, 11.3)
  contentHash: string
}
export interface KnowledgeModule {
  /** REQ-10.1/10.2: score candidates (already pre-selected by the store's BM25 search, <= 15) and explain each relation. */
  relateNote(note: NoteDigest, candidates: NoteDigest[], llm: LlmClient, opts: { model: ModelRef | null; signal: AbortSignal; log: Log }): Promise<{ otherId: string; score: number; reason: string }[]>
  /** REQ-11.1..11.4: walk workspaces (depth 3), find repos/sub-projects, read allowlisted files only. No LLM. */
  scanProjects(workspaces: { id: string; title: string; path: string }[], excluded: string[], opts: { signal: AbortSignal; log: Log }): Promise<ScannedProject[]>
  /** One LLM call per project (cached by contentHash by the lead). */
  buildProjectCard(p: ScannedProject, llm: LlmClient, opts: { model: ModelRef | null; signal: AbortSignal; log: Log }): Promise<ProjectCard>
  /** REQ-11.5..11.7: keyword prefilter, then LLM scoring with why/how in the note's summary language. */
  scoreTips(note: NoteDigest, projects: { id: string; name: string; path: string; card: ProjectCard }[], llm: LlmClient,
    opts: { model: ModelRef | null; signal: AbortSignal; log: Log }): Promise<{ projectId: string; score: number; why: string; how: string }[]>
}

export type { Framework, Length }
