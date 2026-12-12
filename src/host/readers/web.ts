/** Articles and generic web pages (REQ-04.2). Browser UA; HTML parsed in the worker; dev.to via its public API. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { SnError } from '../contracts.ts'
import type { ReaderDeps, ReadOutput } from '../contracts.ts'
import { safeFetch } from './net.ts'
import { readerConfig, UA } from './config.ts'
import { isAbortLike } from './errors.ts'
import { runParseJob } from './files.ts'
import { sniffFile } from './sniff.ts'
import type { ParsedDoc } from './parsers/types.ts'

const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

function out(doc: ParsedDoc, extra: Partial<ReadOutput> = {}): Omit<ReadOutput, 'embed'> {
  return {
    title: doc.title, author: doc.author, siteName: doc.siteName, publishedAt: doc.publishedAt, durationS: null,
    thumbnailUrl: doc.image, text: doc.text, pages: doc.pages, segments: null, transcriptOrigin: null, media: [],
    truncated: doc.truncated || doc.partial, ...extra,
  }
}

/** dev.to: https://dev.to/<user>/<slug> -> GET https://dev.to/api/articles/<user>/<slug> (clean Markdown). */
export function devtoApiUrl(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.hostname.replace(/^www\./, '') !== 'dev.to') return null
    const seg = u.pathname.split('/').filter(Boolean)
    return seg.length === 2 ? `https://dev.to/api/articles/${encodeURIComponent(seg[0])}/${encodeURIComponent(seg[1])}` : null
  } catch { return null }
}

export function fromDevto(j: any): Omit<ReadOutput, 'embed'> | null {
  if (!j || typeof j.body_markdown !== 'string' || !j.body_markdown.trim()) return null
  const text = j.body_markdown.replace(/\r\n?/g, '\n').trim()
  return {
    title: j.title ?? null, author: j.user?.name ?? null, siteName: 'DEV Community',
    publishedAt: typeof j.published_at === 'string' ? new Date(j.published_at).toISOString() : null, durationS: null,
    thumbnailUrl: typeof j.cover_image === 'string' ? j.cover_image : null,
    text: text.slice(0, readerConfig.maxTextChars), pages: null, segments: null, transcriptOrigin: null, media: [],
    truncated: text.length > readerConfig.maxTextChars,
  }
}

export async function readWeb(url: string, deps: ReaderDeps): Promise<Omit<ReadOutput, 'embed'>> {
  const api = devtoApiUrl(url)
  if (api) {
    try {
      const r = await safeFetch(deps.fetch, api, { signal: deps.signal, ua: UA.browser, maxBytes: readerConfig.maxJsonBytes, headers: { accept: 'application/json' } })
      const o = fromDevto(r.json())
      if (o) return o
    } catch (e) { if (isAbortLike(e)) throw e; deps.log.info('smart-notes: dev.to API failed, reading the page', String((e as Error)?.message ?? e)) }
  }
  const r = await safeFetch(deps.fetch, url, { signal: deps.signal, ua: UA.browser, maxBytes: readerConfig.maxHtmlBytes, overflow: 'truncate', headers: { accept: HTML_ACCEPT } })
  const ct = r.contentType.toLowerCase()
  const head = new TextDecoder('latin1').decode(r.bytes.subarray(0, 1024))
  const isPdf = ct.includes('application/pdf') || head.startsWith('%PDF-')
  const isZip = r.bytes[0] === 0x50 && r.bytes[1] === 0x4b
  if (isPdf || isZip || /officedocument/.test(ct)) {
    if (r.truncated) throw new SnError('too_large')
    const name = decodeURIComponent(new URL(r.url).pathname.split('/').pop() || 'document')
    const path = join(deps.tmpDir, 'web-' + randomUUID().slice(0, 8) + (isPdf ? '.pdf' : ''))
    await writeFile(path, r.bytes)
    const s = await sniffFile(path, name)
    if (!s.accepted) throw new SnError('unsupported', 'unsupported document type ' + s.mime)
    const doc = await runParseJob({ type: 'file', path, mime: s.mime, name }, deps.signal)
    if (!doc.text.trim() && !doc.pages?.length) throw new SnError('no_text')
    return out(doc, { title: doc.title ?? name, siteName: new URL(r.url).hostname })
  }
  if (/html|xml/.test(ct) || (!ct && /<html|<!doctype html/i.test(head))) {
    const doc = await runParseJob({ type: 'html', html: r.text(), url: r.url }, deps.signal)
    if (doc.text.trim().split(/\s+/).filter(Boolean).length < 3) throw new SnError('no_text')
    return out(doc, { truncated: doc.truncated || doc.partial || r.truncated, siteName: doc.siteName ?? new URL(r.url).hostname })
  }
  if (/^text\//.test(ct)) {
    const text = r.text().trim()
    if (!text) throw new SnError('no_text')
    return { title: decodeURIComponent(new URL(r.url).pathname.split('/').pop() || '') || null, author: null, siteName: new URL(r.url).hostname, publishedAt: null,
      durationS: null, thumbnailUrl: null, text: text.slice(0, readerConfig.maxTextChars), pages: null, segments: null, transcriptOrigin: null, media: [],
      truncated: r.truncated || text.length > readerConfig.maxTextChars }
  }
  throw new SnError('unsupported', 'unsupported content type ' + (ct || 'unknown'))
}