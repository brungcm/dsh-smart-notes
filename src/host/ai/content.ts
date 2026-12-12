/**
 * Content units for the SummaryAgent: every source extract (and the user's note text) is cut into small units, each with
 * an anchor ("c12") that maps to a citation (REQ-06.7) and keeps the exact extract text used to verify chart values
 * (REQ-07.2). Long content is grouped into slices for map-reduce (plan D8).
 */
import type { Cite, CiteLoc, Extract, Source } from '../../shared/types.ts'
import type { SummarizeInput } from '../contracts.ts'
import { isMostlyUnspaced } from '../../shared/words.ts'

export interface Unit { anchor: string; cite: Cite; label: string; text: string; sourceIndex: number }
export interface SourceHeader { index: number; sourceId: string | null; header: string }
export interface ContentModel { headers: SourceHeader[]; units: Unit[]; anchors: Map<string, Unit>; totalTokens: number; contentWords: number; truncated: boolean }

const UNIT_CHARS = 1200
const MAX_UNITS = 6000
/** Hard cap on content we process at all (about 400k tokens): beyond it the content is truncated and logged. */
export const MAX_CONTENT_CHARS = 1_600_000

/** Rough token estimate: ~4 chars per token for spaced scripts, ~1 token per CJK character. */
export function estimateTokens(text: string): number {
  if (!text) return 0
  const unspaced = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af\u0e00-\u0eff]/g) ?? []).length
  return Math.ceil((text.length - unspaced) / 4 + unspaced * 1.1)
}

export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = s % 60
  const p = (n: number) => String(n).padStart(2, '0')
  return h ? h + ':' + p(m) + ':' + p(ss) : p(m) + ':' + p(ss)
}

function splitLong(text: string, max = UNIT_CHARS): string[] {
  const t = text.trim()
  if (t.length <= max) return t ? [t] : []
  const out: string[] = []
  const sentences = t.split(/(?<=[.!?。！？])\s*/u)
  let cur = ''
  for (const s of sentences) {
    if ((cur + ' ' + s).length > max && cur) { out.push(cur.trim()); cur = '' }
    if (s.length > max) { for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max)); continue }
    cur += (cur ? ' ' : '') + s
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

function sourceHeader(s: Source, n: number, ex: Extract | null): string {
  const kind: Record<string, string> = { youtube: 'YouTube video', x: 'X post', instagram: 'Instagram post', article: 'Article', web: 'Web page', file: 'File' }
  const parts = ['Source S' + n + ': ' + (kind[s.kind] ?? s.kind)]
  if (s.title) parts.push('title: ' + s.title)
  if (s.author) parts.push('author: ' + s.author)
  if (s.siteName) parts.push('site: ' + s.siteName)
  if (s.publishedAt) parts.push('published: ' + s.publishedAt)
  if (s.durationS) parts.push('duration: ' + fmtTime(s.durationS * 1000))
  if (s.file) parts.push('file: ' + s.file.name)
  if (s.url) parts.push('url: ' + s.url)
  if (s.kind === 'youtube' || s.media.some((m) => m.kind === 'video')) {
    if (s.transcriptOrigin === 'missing' || (!ex?.segments?.length && s.kind === 'youtube')) parts.push('transcript: not available (summarize from metadata and text only)')
  }
  if (!ex) parts.push('content: not available (summarize from metadata only)')
  else if (ex.truncated) parts.push('content was truncated by the reader')
  return parts.join(' | ')
}

/** Build the units of one note. Text-only notes use the note body as the only source. */
export function buildContent(input: SummarizeInput): ContentModel {
  const units: Unit[] = []
  const headers: SourceHeader[] = []
  let chars = 0
  let truncated = false
  let words = 0
  const push = (sourceIndex: number, sourceId: string | null, loc: CiteLoc, label: string, text: string) => {
    for (const piece of splitLong(text)) {
      if (units.length >= MAX_UNITS || chars + piece.length > MAX_CONTENT_CHARS) { truncated = true; return }
      chars += piece.length
      words += piece.split(/\s+/).length
      const anchor = 'c' + (units.length + 1)
      units.push({ anchor, cite: { sourceId, loc }, label, text: piece, sourceIndex })
    }
  }

  // the user's own text (title + body + checklist) is always included; it is the content of text-only notes (REQ-04.15)
  const own: string[] = []
  if (input.note.title.trim()) own.push(input.note.title.trim())
  if (input.note.body.trim()) own.push(input.note.body.trim())
  for (const it of input.note.checklist ?? []) own.push('- [' + (it.done ? 'x' : ' ') + '] ' + it.text)
  if (own.length) {
    headers.push({ index: 0, sourceId: null, header: input.sources.length ? "The user's own note text (context, not a source)" : "The user's note (the content to summarize)" })
    const paras = own.join('\n').split(/\n\s*\n/)
    for (const p of paras) push(0, null, { kind: 'body' }, 'note', p)
  }

  input.sources.slice(0, 10).forEach(({ source, extract }, i) => {
    const n = i + 1
    headers.push({ index: n, sourceId: source.id, header: sourceHeader(source, n, extract) })
    if (extract) {
      if (extract.segments?.length) {
        // transcript: one unit per ~60 s window (or UNIT_CHARS)
        let start = extract.segments[0].startMs; let buf: string[] = []; let len = 0
        const flush = () => {
          if (!buf.length) return
          push(n, source.id, { kind: 'time', ms: start }, 'S' + n + ' ' + fmtTime(start), buf.join(' '))
          buf = []; len = 0
        }
        for (const seg of extract.segments) {
          if (buf.length && (seg.startMs - start >= 60_000 || len + seg.text.length > UNIT_CHARS)) flush()
          if (!buf.length) start = seg.startMs
          buf.push(seg.text.trim()); len += seg.text.length
        }
        flush()
      }
      if (extract.pages?.length) {
        for (const p of extract.pages) {
          if (p.noText || !p.text.trim()) push(n, source.id, { kind: 'page', page: p.page }, 'S' + n + ' page ' + p.page, '(this page has no text layer)')
          else for (const para of p.text.split(/\n\s*\n/)) push(n, source.id, { kind: 'page', page: p.page }, 'S' + n + ' page ' + p.page, para)
        }
      }
      const pagesCoverText = !!extract.pages?.length
      if (extract.text.trim() && !pagesCoverText) {
        // web/article/post/file text: section heading (markdown #) or paragraph number
        let heading: string | null = null; let para = 0
        const blocks = extract.text.split(/\n\s*\n|\n(?=#{1,6}\s)/)
        for (const b of blocks) {
          const t = b.trim(); if (!t) continue
          const h = /^#{1,6}\s+(.{1,120})$/m.exec(t.split('\n')[0])
          if (h) { heading = h[1].trim(); const rest = t.split('\n').slice(1).join('\n'); if (!rest.trim()) continue; para++; push(n, source.id, { kind: 'section', label: heading }, 'S' + n + ' § ' + heading, rest); continue }
          para++
          const label = heading ?? ('¶' + para)
          push(n, source.id, { kind: 'section', label }, 'S' + n + ' ' + (heading ? '§ ' + heading : '¶' + para), t)
        }
      }
    }
    source.media.forEach((m, k) => {
      const idx = k + 1
      const bits: string[] = []
      if (m.kind === 'image') {
        if (m.description) bits.push('Image ' + idx + ' description: ' + m.description)
        if (m.visibleText) bits.push('Text visible in image ' + idx + ': ' + m.visibleText)
        if (!bits.length) bits.push('Image ' + idx + ': not described')
      } else {
        const tr = (m.transcript ?? []).map((s) => s.text.trim()).join(' ')
        bits.push(tr ? 'Video ' + idx + ' transcript: ' + tr : 'Video ' + idx + ': no transcript')
      }
      push(n, source.id, { kind: 'media', index: k }, 'S' + n + ' media ' + idx, bits.join('\n'))
    })
  })
  const anchors = new Map(units.map((u) => [u.anchor, u]))
  const totalTokens = units.reduce((a, u) => a + estimateTokens(u.text) + 6, 0) + headers.reduce((a, h) => a + estimateTokens(h.header), 0)
  const contentWords = units.reduce((a, u) => a + (isMostlyUnspaced(u.text) ? Math.round(u.text.length / 1.5) : u.text.split(/\s+/).filter(Boolean).length), 0)
  void words
  return { headers, units, anchors, totalTokens, contentWords, truncated }
}

/** Render units as the data block of a prompt: headers then "[c12 | S1 03:20] text" lines. */
export function renderUnits(model: ContentModel, units: Unit[] = model.units): string {
  const bySource = new Map<number, Unit[]>()
  for (const u of units) { const a = bySource.get(u.sourceIndex) ?? []; a.push(u); bySource.set(u.sourceIndex, a) }
  const out: string[] = []
  for (const h of model.headers) {
    const us = bySource.get(h.index)
    if (!us && units !== model.units) continue
    out.push('## ' + h.header)
    // one line per unit: the anchor always starts the line that holds the text
    for (const u of us ?? []) out.push('[' + u.anchor + ' | ' + u.label + '] ' + u.text.replace(/\s*\n\s*/g, ' / '))
    out.push('')
  }
  return out.join('\n')
}

/** Group units into slices of at most sliceTokens (never splitting a unit). */
export function sliceUnits(units: Unit[], sliceTokens: number): Unit[][] {
  const slices: Unit[][] = []
  let cur: Unit[] = []; let tok = 0
  for (const u of units) {
    const t = estimateTokens(u.text) + 8
    if (cur.length && tok + t > sliceTokens) { slices.push(cur); cur = []; tok = 0 }
    cur.push(u); tok += t
  }
  if (cur.length) slices.push(cur)
  return slices
}

/** Exact extract text behind a list of anchors (for chart value verification). */
export function textOf(model: ContentModel, anchors: string[]): string {
  return anchors.map((a) => model.anchors.get(a)?.text ?? '').join('\n')
}
