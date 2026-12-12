/** PDF text per page with pdfjs-dist (legacy build, no canvas, no eval). Pages without a text layer -> noText (REQ-04.8, 04.9). */
import type { PageText } from '../../../shared/types.ts'
import { SnError } from '../../contracts.ts'
import { emptyDoc, isoOrNull } from './types.ts'
import type { ParseCaps, ParsedDoc } from './types.ts'

let loaded: any = null
async function pdfjs(): Promise<any> {
  if (loaded) return loaded
  // Run pdf.js's worker code on this (already off-main) thread: no extra worker file to resolve after bundling.
  const g = globalThis as any
  if (!g.pdfjsWorker) g.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  loaded = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return loaded
}

export async function parsePdf(bytes: Uint8Array, caps: ParseCaps): Promise<ParsedDoc> {
  const lib = await pdfjs()
  let pdf: any
  let task: any
  try {
    task = lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0, stopAtErrors: false })
    pdf = await task.promise
  } catch (e) {
    const name = (e as Error)?.name ?? ''
    if (/Password/i.test(name)) throw new SnError('unsupported', 'password-protected PDF')
    throw new SnError('unsupported', 'unreadable PDF: ' + String((e as Error)?.message ?? e))
  }
  const doc = emptyDoc()
  try {
    try {
      const md = await pdf.getMetadata()
      const info = md?.info ?? {}
      doc.title = typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : null
      doc.author = typeof info.Author === 'string' && info.Author.trim() ? info.Author.trim() : null
      doc.publishedAt = isoOrNull(info.CreationDate)
    } catch { /* metadata is optional */ }
    const pages: PageText[] = []
    let total = 0
    const n = Math.min(pdf.numPages, caps.maxPages)
    for (let i = 1; i <= n; i++) {
      const page = await pdf.getPage(i)
      const tc = await page.getTextContent()
      let s = ''
      for (const it of tc.items as any[]) { if (typeof it?.str === 'string') s += it.str + (it.hasEOL ? '\n' : '') }
      page.cleanup()
      const text = s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
      const room = Math.max(0, caps.maxTextChars - total)
      const kept = text.slice(0, room)
      if (kept.length < text.length) doc.truncated = true
      total += kept.length
      pages.push({ page: i, text: kept, noText: text.length === 0 })
      if (total >= caps.maxTextChars && i < n) { doc.truncated = true; break }
    }
    if (pdf.numPages > n) doc.truncated = true
    doc.pages = pages
    doc.text = pages.filter((p) => !p.noText).map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n')
    return doc
  } finally { try { await task?.destroy?.() } catch { /* ignore */ } }
}