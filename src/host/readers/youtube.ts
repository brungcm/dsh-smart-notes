/**
 * YouTube reader (REQ-04.5, 04.6, 04.7, 04.16, 04.21). See research/extraction.md §1.
 * Metadata + caption list: InnerTube /youtubei/v1/player as the IOS app, then ANDROID (no PO token needed today).
 * Publish date: WEB player microformat (returned even when WEB playback is refused). Captions: baseUrl + fmt=json3.
 * Cascade (REQ-04.21): manual captions in the video language -> automatic captions in the video language ->
 * captions in another language ('translated' = "another language", used as-is: YouTube machine translation
 * (tlang) answers HTTP 429, so the summary LLM writes in the note language instead) -> yt-dlp single-language
 * subtitles when the timedtext fetch fails -> local STT (yt-dlp audio -> WAV -> Transcriber) only for languages the
 * transcriber supports -> 'missing' (REQ-04.16).
 */
import { SnError } from '../contracts.ts'
import type { Log, ReaderDeps, ReadOutput } from '../contracts.ts'
import type { Segment, TranscriptOrigin } from '../../shared/types.ts'
import { safeFetch } from './net.ts'
import { readerConfig, UA } from './config.ts'
import { parseJson3 } from './captions.ts'
import { isAbortLike } from './errors.ts'
import { ytdlpAudioWav, ytdlpJson, ytdlpSubtitle } from './ytdlp.ts'

export const YT_CLIENTS = {
  IOS: { id: 5, ua: 'com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    ctx: { clientName: 'IOS', clientVersion: '21.26.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' } },
  ANDROID: { id: 3, ua: 'com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip',
    ctx: { clientName: 'ANDROID', clientVersion: '21.26.364', androidSdkVersion: 30, osName: 'Android', osVersion: '11' } },
} as const
const WEB_CLIENT_VERSION = '2.20261209.09.00'
const PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false'

export interface CaptionTrack { baseUrl: string; languageCode: string; kind?: string; vssId?: string }
export interface CaptionCandidate { lang: string; auto: boolean; origin: 'manual' | 'auto' | 'translated'; track: CaptionTrack | null }
export interface TranscriptResult { segments: Segment[]; origin: TranscriptOrigin; lang: string | null }

const baseLang = (l?: string | null) => (l ? l.split(/[-_]/)[0].toLowerCase() : null)

export async function innertubePlayer(videoId: string, client: keyof typeof YT_CLIENTS, deps: ReaderDeps): Promise<any> {
  const c = YT_CLIENTS[client]
  const r = await safeFetch(deps.fetch, PLAYER_URL, {
    signal: deps.signal, method: 'POST', ua: c.ua, maxBytes: readerConfig.maxJsonBytes,
    headers: { 'content-type': 'application/json', 'x-youtube-client-name': String(c.id), 'x-youtube-client-version': c.ctx.clientVersion, origin: 'https://www.youtube.com' },
    body: JSON.stringify({ context: { client: { ...c.ctx, userAgent: c.ua, hl: 'en', gl: 'US' } }, videoId, contentCheckOk: true, racyCheckOk: true }),
  })
  const j = r.json()
  if (!j || typeof j !== 'object') throw new SnError('network', 'empty InnerTube response')
  return j
}

/** Publish date from the WEB client's microformat (best effort, null on any failure). */
export async function webPublishDate(videoId: string, deps: ReaderDeps): Promise<string | null> {
  try {
    const r = await safeFetch(deps.fetch, PLAYER_URL, {
      signal: deps.signal, method: 'POST', ua: UA.browser, maxBytes: readerConfig.maxJsonBytes,
      headers: { 'content-type': 'application/json', 'x-youtube-client-name': '1', 'x-youtube-client-version': WEB_CLIENT_VERSION },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: WEB_CLIENT_VERSION, hl: 'en', gl: 'US' } }, videoId }),
    })
    const m = r.json()?.microformat?.playerMicroformatRenderer
    return isoDate(m?.publishDate ?? m?.uploadDate)
  } catch (e) { if (isAbortLike(e)) throw e; return null }
}

export function isoDate(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  let s = String(v)
  if (/^\d{8}$/.test(s)) s = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00Z`
  const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : s)
  return Number.isFinite(d.getTime()) ? d.toISOString() : null
}

/** Original spoken language: the audio track flagged default ("… original"), else the only ASR track. */
export function originalLanguage(pr: any): string | null {
  const audio = (pr?.streamingData?.adaptiveFormats ?? []).find((f: any) => f?.audioTrack?.audioIsDefault)?.audioTrack
  const fromAudio = baseLang(typeof audio?.id === 'string' ? audio.id.split('.')[0] : null)
  if (fromAudio) return fromAudio
  const asr = (pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).filter((t: any) => t?.kind === 'asr')
  return asr.length === 1 ? baseLang(asr[0].languageCode) : null
}

/** Ordered caption candidates for REQ-04.21 (at most one per language). */
export function captionCandidates(pr: any): CaptionCandidate[] {
  const r = pr?.captions?.playerCaptionsTracklistRenderer
  const tracks: CaptionTrack[] = (r?.captionTracks ?? []).filter((t: any) => typeof t?.baseUrl === 'string' && typeof t?.languageCode === 'string')
  if (!tracks.length) return []
  const orig = originalLanguage(pr)
  const manual = tracks.filter((t) => t.kind !== 'asr'), asr = tracks.filter((t) => t.kind === 'asr')
  const defIdx = r?.audioTracks?.[r?.defaultAudioTrackIndex ?? 0]?.defaultCaptionTrackIndex
  const def = typeof defIdx === 'number' ? tracks[defIdx] : undefined
  const out: CaptionCandidate[] = []
  const add = (t: CaptionTrack | undefined, origin: CaptionCandidate['origin']) => {
    if (t && !out.some((c) => c.track === t)) out.push({ lang: t.languageCode, auto: t.kind === 'asr', origin, track: t })
  }
  if (orig) {
    add(manual.find((t) => baseLang(t.languageCode) === orig), 'manual')
    add(asr.find((t) => baseLang(t.languageCode) === orig), 'auto')
    add(def, 'translated')
    for (const t of [...manual, ...asr]) add(t, 'translated')
  } else {
    // language unknown: YouTube's default track, then the first manual / first automatic track count as the video language
    if (def) add(def, def.kind === 'asr' ? 'auto' : 'manual')
    add(manual[0], 'manual'); add(asr[0], 'auto')
    for (const t of [...manual, ...asr]) add(t, 'translated')
  }
  return out
}

/** Candidates from yt-dlp -J (used when InnerTube is unavailable). */
export function captionCandidatesFromInfo(info: any): CaptionCandidate[] {
  const orig = baseLang(info?.language)
  const subs = Object.keys(info?.subtitles ?? {}).filter((l) => l !== 'live_chat')
  const autos = Object.keys(info?.automatic_captions ?? {})
  const out: CaptionCandidate[] = []
  const add = (lang: string | undefined, auto: boolean, origin: CaptionCandidate['origin']) => { if (lang && !out.some((c) => c.lang === lang && c.auto === auto)) out.push({ lang, auto, origin, track: null }) }
  if (orig) {
    add(subs.find((l) => baseLang(l) === orig), false, 'manual')
    add(autos.find((l) => l === orig + '-orig') ? orig : autos.find((l) => baseLang(l) === orig), true, 'auto')
    add(subs[0], false, 'translated')
  } else { add(subs[0], false, 'manual'); add(autos.find((l) => l.endsWith('-orig'))?.replace(/-orig$/, ''), true, 'auto') }
  return out
}

export async function fetchTrack(track: CaptionTrack, ua: string, deps: ReaderDeps): Promise<Segment[]> {
  const u = new URL(track.baseUrl)
  u.searchParams.set('fmt', 'json3')
  u.searchParams.delete('tlang')
  const r = await safeFetch(deps.fetch, u.toString(), { signal: deps.signal, ua, maxBytes: readerConfig.maxCaptionBytes })
  const body = r.text()
  if (!body.trim()) throw new SnError('no_transcript', 'empty caption body (PO token required)')
  let j: unknown
  try { j = JSON.parse(body) } catch { throw new SnError('no_transcript', 'caption body is not json3') }
  return parseJson3(j)
}

export interface TranscriptInput { videoId: string; url: string; pr: any | null; ua: string | null; info: any | null; durationS: number | null; lang: string | null }

/** REQ-04.21 cascade; never throws except for timeout/cancel. */
export async function youtubeTranscript(inp: TranscriptInput, deps: ReaderDeps): Promise<TranscriptResult> {
  const log: Log = deps.log
  const cands = (inp.pr ? captionCandidates(inp.pr) : inp.info ? captionCandidatesFromInfo(inp.info) : []).slice(0, 3)
  for (const c of cands) {
    if (c.track && inp.ua) {
      try {
        const segs = await fetchTrack(c.track, inp.ua, deps)
        if (segs.length) return { segments: segs, origin: c.origin, lang: c.lang }
        continue
      } catch (e) {
        if (isAbortLike(e)) throw e
        log.warn('smart-notes: timedtext failed, trying yt-dlp', { videoId: inp.videoId, lang: c.lang, error: String((e as Error)?.message ?? e) })
      }
    }
    if (deps.tools.ytDlp) {
      try {
        const segs = await ytdlpSubtitle(inp.url, c.lang, c.auto, deps)
        if (segs?.length) return { segments: segs, origin: c.origin, lang: c.lang }
      } catch (e) {
        if (isAbortLike(e)) throw e
        log.warn('smart-notes: yt-dlp subtitles failed', { videoId: inp.videoId, lang: c.lang, error: String((e as Error)?.message ?? e) })
      }
    }
  }
  const local = await localTranscript(inp.url, inp.lang, inp.durationS, deps)
  return local ?? { segments: [], origin: 'missing', lang: null }
}

/** Local STT for a page URL via yt-dlp audio. null when unavailable, unsupported or failed (REQ-04.16). */
export async function localTranscript(url: string, lang: string | null, durationS: number | null, deps: ReaderDeps): Promise<TranscriptResult | null> {
  const tr = deps.transcriber
  if (!tr || !deps.tools.ytDlp || !deps.tools.ffmpeg) return null
  if (durationS !== null && durationS > readerConfig.maxLocalSttSeconds) return null
  const b = baseLang(lang)
  const sttLang = b ? (tr.languages.includes(b) ? b : null) : (tr.languages.includes('auto') ? 'auto' : null)
  if (!sttLang) { deps.log.info('smart-notes: local transcription skipped, language not supported', { lang }); return null }
  try {
    const wav = await ytdlpAudioWav(url, deps)
    const segs = await tr.transcribeFile(wav, sttLang, deps.signal)
    return segs.length ? { segments: segs, origin: 'local', lang: b } : null
  } catch (e) {
    if (isAbortLike(e) || deps.signal.aborted) throw e
    deps.log.warn('smart-notes: local transcription failed', String((e as Error)?.message ?? e))
    return null
  }
}

function statusError(st: string | undefined, reason: string): SnError {
  if (st === 'ERROR') return new SnError('not_found', reason || 'video unavailable')
  if (st === 'LOGIN_REQUIRED' || st === 'UNPLAYABLE' || st === 'AGE_CHECK_REQUIRED') return new SnError('login_required', reason)
  if (st === 'LIVE_STREAM_OFFLINE') return new SnError('unsupported', reason)
  return new SnError('network', reason || 'YouTube player failed')
}

export async function readYouTube(videoId: string, url: string, deps: ReaderDeps): Promise<Omit<ReadOutput, 'embed'>> {
  const datePromise = webPublishDate(videoId, deps)
  datePromise.catch(() => {})
  let ok: { pr: any; ua: string } | null = null
  let metaOnly: any = null
  let lastSt: string | undefined, lastReason = '', lastErr: unknown = null
  for (const client of ['IOS', 'ANDROID'] as const) {
    try {
      const pr = await innertubePlayer(videoId, client, deps)
      lastSt = pr.playabilityStatus?.status; lastReason = String(pr.playabilityStatus?.reason ?? '')
      if (lastSt === 'OK' && pr.videoDetails) { ok = { pr, ua: YT_CLIENTS[client].ua }; break }
      if (pr.videoDetails?.title && !metaOnly) metaOnly = pr
      if (lastSt === 'ERROR') break
    } catch (e) { if (isAbortLike(e)) throw e; lastErr = e }
  }
  const watchUrl = 'https://www.youtube.com/watch?v=' + videoId
  let info: any = null
  if (!ok && !metaOnly && deps.tools.ytDlp && lastSt !== 'ERROR') {
    try { info = await ytdlpJson(watchUrl, deps) } catch (e) { if (isAbortLike(e)) throw e; if (!lastSt) lastErr = e }
  }
  if (!ok && !metaOnly && !info) {
    if (lastSt) throw statusError(lastSt, lastReason)
    throw lastErr instanceof SnError ? lastErr : new SnError('network', String((lastErr as Error)?.message ?? 'YouTube unavailable'))
  }
  const vd = (ok?.pr ?? metaOnly)?.videoDetails
  const thumbs: any[] = vd?.thumbnail?.thumbnails ?? []
  const bestThumb = thumbs.reduce((a: any, b: any) => ((b?.width ?? 0) > (a?.width ?? 0) ? b : a), null)
  const durationS = vd ? (Number(vd.lengthSeconds) || null) : (Number(info?.duration) || null)
  const description = String((vd ? vd.shortDescription : info?.description) ?? '')
  const lang = ok ? originalLanguage(ok.pr) : baseLang(info?.language)
  let tr: TranscriptResult = { segments: [], origin: 'missing', lang: null }
  if (ok || info) tr = await youtubeTranscript({ videoId, url: watchUrl, pr: ok?.pr ?? null, ua: ok?.ua ?? null, info, durationS, lang }, deps)
  let publishedAt = await datePromise
  if (!publishedAt && info) publishedAt = isoDate(info.upload_date)
  const cap = readerConfig.maxTextChars
  return {
    title: (vd?.title ?? info?.title ?? null) || null,
    author: (vd?.author ?? info?.channel ?? info?.uploader ?? null) || null,
    siteName: 'YouTube',
    publishedAt,
    durationS,
    thumbnailUrl: bestThumb?.url ?? info?.thumbnail ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    text: description.slice(0, cap),
    pages: null,
    segments: tr.segments.length ? tr.segments : null,
    transcriptOrigin: tr.origin,
    media: [],
    truncated: description.length > cap,
  }
}
/** Transcript only (REQ-04.20 for a YouTube video referenced from a post). */
export async function youtubeTranscriptById(videoId: string, deps: ReaderDeps): Promise<TranscriptResult> {
  const url = 'https://www.youtube.com/watch?v=' + videoId
  for (const client of ['IOS', 'ANDROID'] as const) {
    try {
      const pr = await innertubePlayer(videoId, client, deps)
      if (pr.playabilityStatus?.status === 'OK' && pr.videoDetails) {
        return youtubeTranscript({ videoId, url, pr, ua: YT_CLIENTS[client].ua, info: null, durationS: Number(pr.videoDetails.lengthSeconds) || null, lang: originalLanguage(pr) }, deps)
      }
      if (pr.playabilityStatus?.status === 'ERROR') break
    } catch (e) { if (isAbortLike(e)) throw e }
  }
  return { segments: [], origin: 'missing', lang: null }
}
