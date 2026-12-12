/** yt-dlp wrappers. Every URL is SSRF-checked before the child process gets it (NFR-18). */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { SnError } from '../contracts.ts'
import type { ReaderDeps } from '../contracts.ts'
import type { Segment } from '../../shared/types.ts'
import { assertPublicUrl } from './net.ts'
import { run, toolEnv } from './proc.ts'
import { readerConfig } from './config.ts'
import { parseJson3 } from './captions.ts'

function base(deps: ReaderDeps): string[] {
  const a = ['--no-update', '--ignore-config', '--no-playlist', '--no-progress', '--no-warnings']
  if (deps.tools.ffmpeg) a.push('--ffmpeg-location', deps.tools.ffmpeg)
  return a
}
function need(deps: ReaderDeps): string { if (!deps.tools.ytDlp) throw new SnError('unsupported', 'yt-dlp is not installed'); return deps.tools.ytDlp }
function failure(stderr: string): SnError {
  if (/sign in|login|log in|private|members|age/i.test(stderr)) return new SnError('login_required', stderr.slice(-300))
  if (/not available|unavailable|does not exist|404|no video/i.test(stderr)) return new SnError('not_found', stderr.slice(-300))
  if (/429|too many requests/i.test(stderr)) return new SnError('http_429', stderr.slice(-300))
  return new SnError('network', stderr.slice(-300) || 'yt-dlp failed')
}
async function findOut(dir: string, prefix: string, ext: string): Promise<string | null> {
  const f = (await readdir(dir)).find((n) => n.startsWith(prefix) && n.endsWith(ext))
  return f ? join(dir, f) : null
}

/** yt-dlp -J (metadata, subtitle lists). */
export async function ytdlpJson(url: string, deps: ReaderDeps): Promise<any> {
  const bin = need(deps); await assertPublicUrl(url)
  const r = await run(bin, [...base(deps), '-J', '--skip-download', '--', url], { signal: deps.signal, timeoutMs: readerConfig.timeouts.tool, env: toolEnv(deps.tools) })
  if (r.code !== 0) throw failure(r.stderr)
  try { return JSON.parse(r.stdout) } catch { throw new SnError('internal', 'yt-dlp returned invalid JSON') }
}

/** Downloads one subtitle language as json3 and parses it; null when nothing was written. */
export async function ytdlpSubtitle(url: string, lang: string, auto: boolean, deps: ReaderDeps): Promise<Segment[] | null> {
  const bin = need(deps); await assertPublicUrl(url)
  const prefix = 'subs-' + randomUUID().slice(0, 8)
  const args = [...base(deps), '--skip-download', auto ? '--write-auto-subs' : '--write-subs', '--sub-langs', auto ? `${lang}-orig,${lang}` : lang,
    '--sub-format', 'json3', '-o', join(deps.tmpDir, prefix + '.%(ext)s'), '--', url]
  const r = await run(bin, args, { signal: deps.signal, timeoutMs: readerConfig.timeouts.tool, env: toolEnv(deps.tools) })
  const file = await findOut(deps.tmpDir, prefix, '.json3')
  if (!file) { if (r.code !== 0) throw failure(r.stderr); return null }
  const segs = parseJson3(JSON.parse(await readFile(file, 'utf8')))
  return segs.length ? segs : null
}

/** Best audio as 16 kHz mono WAV in deps.tmpDir (needs ffmpeg). */
export async function ytdlpAudioWav(url: string, deps: ReaderDeps): Promise<string> {
  const bin = need(deps); await assertPublicUrl(url)
  if (!deps.tools.ffmpeg) throw new SnError('unsupported', 'ffmpeg is not installed')
  const prefix = 'audio-' + randomUUID().slice(0, 8)
  const args = [...base(deps), '-f', '139/worstaudio[ext=m4a]/bestaudio/best', '-x', '--audio-format', 'wav',
    '--postprocessor-args', 'ExtractAudio:-ac 1 -ar 16000', '-o', join(deps.tmpDir, prefix + '.%(ext)s'), '--', url]
  const r = await run(bin, args, { signal: deps.signal, timeoutMs: readerConfig.timeouts.video, env: toolEnv(deps.tools) })
  const file = await findOut(deps.tmpDir, prefix, '.wav')
  if (!file) throw r.code !== 0 ? failure(r.stderr) : new SnError('no_transcript', 'no audio')
  return file
}

/** Direct media URL of a post video (Instagram reels have no URL in the embed). */
export async function ytdlpMediaUrl(url: string, deps: ReaderDeps): Promise<string | null> {
  const bin = need(deps); await assertPublicUrl(url)
  const r = await run(bin, [...base(deps), '-f', 'best[ext=mp4]/best', '-g', '--', url], { signal: deps.signal, timeoutMs: readerConfig.timeouts.tool, env: toolEnv(deps.tools) })
  if (r.code !== 0) throw failure(r.stderr)
  const line = r.stdout.split('\n').map((s) => s.trim()).find((s) => /^https:\/\//.test(s))
  return line ?? null
}
