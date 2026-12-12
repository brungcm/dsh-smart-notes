/** Post media: download with real-type checks, and transcription of post videos (REQ-04.17, 04.20). */
import { open, rename, unlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { SnError } from '../contracts.ts'
import type { ReaderDeps } from '../contracts.ts'
import type { Segment, TranscriptOrigin } from '../../shared/types.ts'
import { assertPublicUrl, openSafe } from './net.ts'
import { readerConfig, UA } from './config.ts'
import { abortError, deadline, isAbortLike, toSnError } from './errors.ts'
import { sniffMediaBytes } from './sniff.ts'
import { toWav } from './ffmpeg.ts'
import { ytdlpAudioWav } from './ytdlp.ts'
import { classifyUrl } from '../../shared/url.ts'
import { youtubeTranscriptById } from './youtube.ts'

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/heic': 'heic', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' }
const isMetaCdn = (h: string) => /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(h)

/** Downloads one image or video to dir as <sha256>.<ext>. Refuses HTML/SVG/anything whose bytes are not a known image/video. */
export async function downloadMedia(url: string, dir: string, maxBytes: number, deps: ReaderDeps): Promise<{ path: string; mime: string; size: number }> {
  let host: string
  try { host = new URL(url).hostname } catch { throw new SnError('unsupported', 'invalid media URL') }
  const ms = maxBytes > 25 * 1024 * 1024 ? readerConfig.timeouts.video : readerConfig.timeouts.page
  const dl = deadline(deps.signal, ms)
  const tmp = join(dir, 'dl-' + randomUUID() + '.part')
  let fh: Awaited<ReturnType<typeof open>> | null = null
  let opened: Awaited<ReturnType<typeof openSafe>> | null = null
  try {
    opened = await openSafe(deps.fetch, url, { signal: dl.signal, ua: isMetaCdn(host) ? UA.product : UA.browser, timeoutMs: ms, headers: { accept: 'image/avif,image/webp,image/*,video/*;q=0.9,*/*;q=0.5' } })
    const { res } = opened
    const ct = (res.headers.get('content-type') ?? '').toLowerCase()
    if (/text\/|svg|json|javascript|xml|mpegurl/.test(ct)) { await res.body?.cancel().catch(() => {}); throw new SnError('unsupported', 'not an image or video: ' + ct) }
    const declared = Number(res.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > maxBytes) { await res.body?.cancel().catch(() => {}); throw new SnError('too_large') }
    if (!res.body) throw new SnError('unsupported', 'empty media response')
    await mkdir(dir, { recursive: true })
    fh = await open(tmp, 'w')
    const hash = createHash('sha256')
    const reader = res.body.getReader()
    let size = 0
    let head = new Uint8Array(0)
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>
      try { chunk = await reader.read() } catch (e) { if (dl.signal.aborted) throw abortError(dl.signal); throw new SnError('network', String((e as Error)?.message ?? e)) }
      if (chunk.done) break
      const v = chunk.value
      size += v.byteLength
      if (size > maxBytes) { await reader.cancel().catch(() => {}); throw new SnError('too_large') }
      if (head.length < 64) { const h = new Uint8Array(Math.min(64, head.length + v.length)); h.set(head); h.set(v.subarray(0, h.length - head.length), head.length); head = h }
      hash.update(v)
      await fh.write(v)
    }
    await fh.close(); fh = null
    const mime = sniffMediaBytes(head)
    if (!mime) throw new SnError('unsupported', 'unknown media bytes')
    const sha = hash.digest('hex')
    const path = join(dir, sha + '.' + (EXT[mime] ?? 'bin'))
    await rename(tmp, path)
    return { path, mime, size }
  } catch (e) {
    await fh?.close().catch(() => {})
    await unlink(tmp).catch(() => {})
    throw toSnError(e, dl.signal)
  } finally { opened?.dispose(); dl.dispose() }
}

/** Direct media file (mp4/m3u8 on a CDN) vs. a page that yt-dlp must resolve. */
export function isDirectMediaUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (/\.(mp4|m4v|mov|webm|m3u8|mp3|m4a|aac|wav|ogg|opus)$/i.test(u.pathname)) return true
    return u.hostname === 'video.twimg.com' || (isMetaCdn(u.hostname) && /\/o1\/v\/|\.mp4/.test(u.pathname))
  } catch { return false }
}

/** REQ-04.20: transcript of a post video. Platform captions for YouTube links; otherwise local STT; 'missing' when not possible (REQ-04.16). */
export async function transcribeMedia(url: string, deps: ReaderDeps): Promise<{ segments: Segment[]; origin: TranscriptOrigin }> {
  const dl = deadline(deps.signal, readerConfig.timeouts.video)
  const d: ReaderDeps = { ...deps, signal: dl.signal }
  const missing = { segments: [] as Segment[], origin: 'missing' as TranscriptOrigin }
  try {
    const c = classifyUrl(url)
    if (c?.kind === 'youtube' && c.embed) { const r = await youtubeTranscriptById(c.embed.id, d); return { segments: r.segments, origin: r.origin } }
    if (!d.transcriber) return missing
    let wav: string | null = null
    if (isDirectMediaUrl(url)) {
      if (!d.tools.ffmpeg) return missing
      await assertPublicUrl(url)
      wav = await toWav(d.tools, url, d.tmpDir, d.signal)
    } else if (d.tools.ytDlp && d.tools.ffmpeg) {
      wav = await ytdlpAudioWav(url, d)
    }
    if (!wav) return missing
    const segs = await d.transcriber.transcribeFile(wav, null, d.signal)
    return segs.length ? { segments: segs.slice(0, readerConfig.maxSegments), origin: 'local' } : missing
  } catch (e) {
    if (isAbortLike(e) || dl.signal.aborted) throw toSnError(e, dl.signal)
    d.log.warn('smart-notes: post video transcription failed', String((e as Error)?.message ?? e))
    return missing
  } finally { dl.dispose() }
}
