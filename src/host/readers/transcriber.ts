/**
 * Local speech-to-text on top of ctx.speechToText (REQ-04.7). The service takes one 16 kHz mono PCM16 WAV of
 * at most ~131 s per call and returns text without timestamps, so we cut the audio at silences into chunks of
 * at most 30 s (ffmpeg silencedetect) and use each chunk's offset as the segment timestamp.
 */
import { readFile, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SnError } from '../contracts.ts'
import type { ExternalTools, Log, Transcriber } from '../contracts.ts'
import type { Segment } from '../../shared/types.ts'
import { abortError, isAbortLike } from './errors.ts'
import { cutWav, detectSilences, planChunks } from './ffmpeg.ts'

const DEFAULT_LANGS = ['auto', 'zh', 'en', 'yue', 'ja', 'ko']
export const CHUNK_MAX_S = 30

export function cleanSttText(t: unknown): string {
  return typeof t === 'string' ? t.replace(/<\|[^|>]*\|>/g, ' ').replace(/\s+/g, ' ').trim() : ''
}

export function createTranscriber(ctx: any, tools: ExternalTools, log: Log): Transcriber | null {
  const stt = ctx?.speechToText
  if (!stt || typeof stt.transcribe !== 'function' || typeof stt.resolve !== 'function') return null
  if (!tools.ffmpeg) { log.warn('smart-notes: local transcription disabled (ffmpeg not found)'); return null }
  let languages = DEFAULT_LANGS
  let providerId: string | undefined
  try {
    const snap = stt.snapshot?.()
    const sel = snap?.selection?.providerId
    const p = (snap?.providers ?? []).find((x: any) => x?.id === sel) ?? snap?.providers?.[0]
    if (Array.isArray(p?.languages) && p.languages.length) languages = p.languages.map(String)
    if (typeof p?.id === 'string') providerId = p.id
  } catch (e) { log.warn('smart-notes: speechToText snapshot failed', String(e)) }

  return {
    languages,
    async transcribeFile(path: string, lang: string | null, signal: AbortSignal): Promise<Segment[]> {
      const language = lang && languages.includes(lang) ? lang : 'auto'
      const info = await detectSilences(tools, path, signal)
      const plan = planChunks(info, CHUNK_MAX_S)
      const segs: Segment[] = []
      for (const c of plan) {
        if (signal.aborted) throw abortError(signal)
        if (c.end - c.start < 0.3) continue
        const chunk = await cutWav(tools, path, c.start, c.end - c.start, dirname(path), signal)
        try {
          const audio = new Uint8Array(await readFile(chunk))
          let spec: unknown
          try { spec = stt.resolve(providerId ? { audio, providerId, language } : { audio, language }) }
          catch (e) { throw new SnError('unsupported', 'speech-to-text: ' + String((e as Error)?.message ?? e)) }
          let res: any
          try { res = await stt.transcribe(spec, signal) }
          catch (e) { if (signal.aborted || isAbortLike(e)) throw abortError(signal); throw new SnError('no_transcript', 'speech-to-text failed: ' + String((e as Error)?.message ?? e)) }
          const text = cleanSttText(res?.text)
          if (text) segs.push({ startMs: Math.round(c.start * 1000), endMs: Math.round(c.end * 1000), text })
        } finally { await unlink(chunk).catch(() => {}) }
      }
      return segs
    },
  }
}
