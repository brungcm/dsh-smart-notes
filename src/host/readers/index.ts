/**
 * READERS module (contracts.ts ReadersModule): content extraction, media download, transcription.
 * Research and fragility notes: specs/001-smart-notes/research/extraction.md.
 */
import { stat } from 'node:fs/promises'
import { SnError } from '../contracts.ts'
import type { ReadInput, ReaderDeps, ReadOutput, ReadersModule } from '../contracts.ts'
import { classifyUrl } from '../../shared/url.ts'
import { readerConfig } from './config.ts'
import { deadline, raceAbort, toSnError } from './errors.ts'
import { readYouTube } from './youtube.ts'
import { readX } from './x.ts'
import { readInstagram } from './instagram.ts'
import { readWeb } from './web.ts'
import { runParseJob } from './files.ts'
import { sniffFile } from './sniff.ts'
import { ACCEPTED_MIMES } from './mime.ts'
import { downloadMedia, transcribeMedia } from './media.ts'
import { findTools } from './tools.ts'
import { createTranscriber } from './transcriber.ts'

export { classifyUrl, sniffFile, downloadMedia, transcribeMedia, findTools, createTranscriber }
export { readerConfig } from './config.ts'

/** NFR-08: per-kind deadline. */
export function timeoutFor(input: ReadInput): number {
  return input.kind === 'youtube' ? readerConfig.timeouts.video : input.kind === 'file' ? readerConfig.timeouts.file : readerConfig.timeouts.page
}

async function readFileSource(f: NonNullable<ReadInput['file']>, deps: ReaderDeps): Promise<ReadOutput> {
  let mime = f.mime
  if (!ACCEPTED_MIMES.includes(mime)) {
    const s = await sniffFile(f.path, f.name)
    if (!s.accepted) throw new SnError('unsupported', 'file type not accepted: ' + s.mime)
    mime = s.mime
  }
  const st = await stat(f.path)
  if (st.size > readerConfig.maxFileBytes) throw new SnError('too_large')
  const doc = await runParseJob({ type: 'file', path: f.path, mime, name: f.name }, deps.signal)
  if (!doc.text.trim() && !doc.pages?.length) throw new SnError('no_text')
  return {
    title: doc.title ?? (f.name.replace(/\.[^.]+$/, '') || null), author: doc.author, siteName: null, publishedAt: doc.publishedAt,
    durationS: null, thumbnailUrl: null, text: doc.text, pages: doc.pages, segments: null, transcriptOrigin: null, media: [], embed: null,
    truncated: doc.truncated,
  }
}

async function dispatch(input: ReadInput, deps: ReaderDeps): Promise<ReadOutput> {
  if (input.kind === 'file') {
    if (!input.file) throw new SnError('unsupported', 'file source without a file')
    return readFileSource(input.file, deps)
  }
  if (!input.url) throw new SnError('unsupported', 'source without a URL')
  const c = classifyUrl(input.url)
  if (!c) throw new SnError('unsupported', 'not an http(s) URL')
  switch (c.kind) {   // the URL decides how it is read (input.kind is informational)
    case 'youtube': return { ...(await readYouTube(c.embed!.id, c.url, deps)), embed: c.embed }
    case 'x': return { ...(await readX(c.embed!.id, deps)), embed: c.embed }
    case 'instagram': return { ...(await readInstagram(c.embed!.id, c.url, deps)), embed: c.embed }
    default: return { ...(await readWeb(c.url, deps)), embed: null }
  }
}

/** REQ-04.2..04.9, 04.21. Throws SnError; enforces NFR-08 per-kind deadlines and deps.signal. */
export async function readSource(input: ReadInput, deps: ReaderDeps): Promise<ReadOutput> {
  const dl = deadline(deps.signal, timeoutFor(input))
  const d: ReaderDeps = { ...deps, signal: dl.signal }
  try { return await raceAbort(dispatch(input, d), dl.signal) }
  catch (e) { throw toSnError(e, dl.signal) }
  finally { dl.dispose() }
}

export const readers: ReadersModule = { classifyUrl, readSource, downloadMedia, transcribeMedia, sniffFile, findTools, createTranscriber }
