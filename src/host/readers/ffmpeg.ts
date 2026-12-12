import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { SnError } from '../contracts.ts'
import type { ExternalTools } from '../contracts.ts'
import { run, toolEnv } from './proc.ts'
import { readerConfig } from './config.ts'

const WAV_ARGS = ['-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-fflags', '+bitexact', '-map_metadata', '-1', '-f', 'wav']

/** input (local path or already SSRF-checked https URL) -> 16 kHz mono PCM16 WAV. null when the input has no audio stream. */
export async function toWav(tools: ExternalTools, input: string, dir: string, signal: AbortSignal): Promise<string | null> {
  if (!tools.ffmpeg) throw new SnError('unsupported', 'ffmpeg is not installed')
  const out = join(dir, 'wav-' + randomUUID().slice(0, 8) + '.wav')
  const remote = /^https?:/i.test(input)
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y',
    ...(remote ? ['-protocol_whitelist', 'https,tls,tcp,crypto,hls,file,http', '-user_agent', 'Mozilla/5.0 (compatible; dsh-smart-notes/0.1)'] : []),
    '-i', input, ...WAV_ARGS, out]
  const r = await run(tools.ffmpeg, args, { signal, timeoutMs: readerConfig.timeouts.video, env: toolEnv(tools) })
  if (r.code !== 0) {
    if (/does not contain any stream|matches no streams|no audio/i.test(r.stderr)) return null
    if (/40[13]|Forbidden|Unauthorized/i.test(r.stderr)) throw new SnError('forbidden', r.stderr.slice(-300))
    if (/404|Not Found/i.test(r.stderr)) throw new SnError('not_found', r.stderr.slice(-300))
    throw new SnError('unsupported', r.stderr.slice(-300) || 'ffmpeg failed')
  }
  try { if ((await stat(out)).size <= 44) return null } catch { return null }
  return out
}

export interface SilenceInfo { durationS: number; silences: { start: number; end: number }[] }
export async function detectSilences(tools: ExternalTools, path: string, signal: AbortSignal): Promise<SilenceInfo> {
  if (!tools.ffmpeg) throw new SnError('unsupported', 'ffmpeg is not installed')
  const r = await run(tools.ffmpeg, ['-hide_banner', '-nostdin', '-nostats', '-i', path, '-af', 'silencedetect=n=-35dB:d=0.4', '-f', 'null', '-'],
    { signal, timeoutMs: readerConfig.timeouts.video, env: toolEnv(tools) })
  if (r.code !== 0) throw new SnError('unsupported', r.stderr.slice(-300))
  const silences: { start: number; end: number }[] = []
  let open: number | null = null
  for (const line of r.stderr.split('\n')) {
    const s = /silence_start: (-?[\d.]+)/.exec(line); if (s) open = Math.max(0, Number(s[1]))
    const e = /silence_end: ([\d.]+)/.exec(line); if (e && open !== null) { silences.push({ start: open, end: Number(e[1]) }); open = null }
  }
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(r.stderr)
  let durationS = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0
  const t = [...r.stderr.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop()
  if (t) durationS = Math.max(durationS, Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]))
  if (open !== null) silences.push({ start: open, end: durationS })
  return { durationS, silences }
}

/** Plans chunk boundaries of at most maxS seconds, cutting in the middle of a silence when one is available. */
export function planChunks(info: SilenceInfo, maxS = 30, minS = 8): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  let start = 0
  const total = info.durationS
  while (start < total - 0.05 && out.length < 100_000) {
    if (total - start <= maxS) { out.push({ start, end: total }); break }
    const cands = info.silences.map((s) => (s.start + s.end) / 2).filter((m) => m > start + minS && m <= start + maxS)
    const end = cands.length ? cands[cands.length - 1] : start + maxS
    out.push({ start, end }); start = end
  }
  return out
}

export async function cutWav(tools: ExternalTools, path: string, startS: number, lenS: number, dir: string, signal: AbortSignal): Promise<string> {
  const out = join(dir, 'chunk-' + randomUUID().slice(0, 8) + '.wav')
  const r = await run(tools.ffmpeg!, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-ss', startS.toFixed(3), '-t', lenS.toFixed(3), '-i', path, ...WAV_ARGS, out],
    { signal, timeoutMs: readerConfig.timeouts.tool, env: toolEnv(tools) })
  if (r.code !== 0) throw new SnError('unsupported', r.stderr.slice(-300))
  return out
}
