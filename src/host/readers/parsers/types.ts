import type { PageText } from '../../../shared/types.ts'

export interface ParseCaps { maxTextChars: number; maxPages: number; maxSheetRows: number; maxSheetCols: number; maxSheets: number }
export type ParseJob =
  | { type: 'file'; path: string; mime: string; name: string; caps: ParseCaps }
  | { type: 'html'; html: string; url: string; caps: ParseCaps }

/** Result of parsing one document (worker -> main thread; plain JSON). */
export interface ParsedDoc {
  text: string
  pages: PageText[] | null
  truncated: boolean
  title: string | null
  author: string | null
  publishedAt: string | null
  siteName: string | null
  lang: string | null
  image: string | null
  /** Paywall / member-only: only part of the content was readable. */
  partial: boolean
}

export function emptyDoc(): ParsedDoc {
  return { text: '', pages: null, truncated: false, title: null, author: null, publishedAt: null, siteName: null, lang: null, image: null, partial: false }
}

/** Caps a text; returns [text, truncated]. */
export function capText(s: string, max: number): [string, boolean] { return s.length > max ? [s.slice(0, max), true] : [s, false] }

export function isoOrNull(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null
  let s = v.trim()
  const pdf = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s)
  if (pdf) s = `${pdf[1]}-${pdf[2] ?? '01'}-${pdf[3] ?? '01'}T${pdf[4] ?? '00'}:${pdf[5] ?? '00'}:${pdf[6] ?? '00'}Z`
  const d = new Date(s)
  return Number.isFinite(d.getTime()) ? d.toISOString() : null
}
