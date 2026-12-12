import type { Segment } from '../../shared/types.ts'
import { readerConfig } from './config.ts'

/** YouTube json3 caption payload -> timestamped segments (both InnerTube timedtext and yt-dlp output). */
export function parseJson3(j: any): Segment[] {
  const out: Segment[] = []
  for (const ev of (j?.events ?? []) as any[]) {
    if (!ev?.segs || ev.aAppend) continue                     // aAppend = rolling-caption continuation line
    const text = ev.segs.map((s: any) => (typeof s?.utf8 === 'string' ? s.utf8 : '')).join('').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const startMs = Math.max(0, Math.round(Number(ev.tStartMs) || 0))
    out.push({ startMs, endMs: startMs + Math.max(0, Math.round(Number(ev.dDurationMs) || 0)), text })
    if (out.length >= readerConfig.maxSegments) break
  }
  return out
}

export function segmentsText(segs: Segment[]): string { return segs.map((s) => s.text).join(' ') }
