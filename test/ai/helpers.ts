import type { LlmCallOptions, LlmCallResult, LlmClient, Log } from '../../src/host/contracts.ts'
import type { Extract, ModelCatalog, ModelRef, Note, Source } from '../../src/shared/types.ts'
import type { SummarizeInput } from '../../src/host/contracts.ts'

export const quietLog: Log & { lines: string[] } = Object.assign(
  { info() {}, warn() {}, error() {} },
  { lines: [] as string[] },
)
export function recLog(): Log & { lines: string[] } {
  const lines: string[] = []
  return { lines, info: (m) => lines.push('info ' + m), warn: (m) => lines.push('warn ' + m), error: (m) => lines.push('error ' + m) }
}

export type Script = (o: LlmCallOptions, i: number) => string | Partial<LlmCallResult>

/** Scripted fake LlmClient: each call takes the next script (the last one repeats). Records every call. */
export function fakeLlm(scripts: Script[], o: { vision?: boolean; window?: number | null; catalog?: ModelCatalog; visionModels?: string[] } = {}) {
  const calls: LlmCallOptions[] = []
  const route: ModelRef = { provider: 'fake', model: 'm1' }
  const client: LlmClient & { calls: LlmCallOptions[] } = {
    calls,
    available: () => true,
    async call(opts) {
      calls.push(opts)
      const s = scripts[Math.min(calls.length - 1, scripts.length - 1)]
      const r = s(opts, calls.length - 1)
      const base: LlmCallResult = { text: '', usage: { inputTokens: 100, outputTokens: 50 }, route: opts.model ?? route, truncated: false }
      return typeof r === 'string' ? { ...base, text: r } : { ...base, ...r }
    },
    async catalog() { return o.catalog ?? { dshDefault: route, groups: [{ id: 'fake', name: 'Fake', models: [{ provider: 'fake', model: 'm1', name: 'M1', vision: !!o.vision }] }] } },
    resolve: (m) => m ?? route,
    async supportsImages(m) { return o.visionModels ? o.visionModels.includes((m ?? route).model) : !!o.vision },
    async contextWindow() { return o.window === undefined ? 200_000 : o.window },
  }
  return client
}

let seq = 0
export function source(p: Partial<Source> = {}): Source {
  seq++
  return {
    id: 's' + seq, noteId: 'n1', kind: 'article', url: 'https://example.com/a' + seq, file: null, title: 'Article ' + seq, author: 'Ann', siteName: 'Example',
    publishedAt: '2026-01-01', durationS: null, thumbnail: null, lang: 'en', status: 'ready', statusReason: null, transcriptOrigin: null,
    embed: null, media: [], pasted: false, createdAt: '2026-01-01T00:00:00Z', ...p,
  }
}
export function extract(sourceId: string, p: Partial<Extract> = {}): Extract {
  return { sourceId, text: '', pages: null, segments: null, truncated: false, ...p }
}

export function noteOf(p: Partial<Note> = {}): SummarizeInput['note'] {
  return { title: 'Test note', body: '', checklist: null, objective: '', length: 'short', framework: 'sentence', summaryLang: 'en', model: null, ...p }
}

/** n distinct-looking words */
export function words(n: number, seed = 'word'): string {
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push(seed + (i % 97))
  return out.join(' ')
}

/** Sentence-framework body JSON with about total words split into lines of 20 words, each citing anchors. */
export function sentenceBody(total: number, cites: string[] = ['c1']) {
  const lines = []
  for (let left = total; left > 0; left -= 20) lines.push({ text: words(Math.min(20, left), 'fact'), cites })
  return { kind: 'sentence', lines }
}

export function reply(p: Record<string, unknown>): string {
  return JSON.stringify({ framework: 'sentence', executive: words(40, 'exec'), body: sentenceBody(200), objective: null, visuals: [], keywords: ['alpha', 'beta'], entities: ['Acme'], ...p })
}

export const ctrl = () => new AbortController().signal
