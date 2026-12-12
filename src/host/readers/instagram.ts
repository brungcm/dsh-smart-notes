/**
 * Instagram reader (REQ-04.4, 04.14). See research/extraction.md §3.
 * /p/<code>/embed/captioned/ fetched with a NON-browser User-Agent (browser UAs get a login-wall shell from Node):
 *  - carousels / videos: inline "contextJSON" -> gql_data.shortcode_media (caption, owner, children in order, video_url)
 *  - single images: contextJSON is null; server-rendered .Caption / .UsernameText / img.EmbeddedMediaImage srcset
 * Date: the shortcode is the base64url media id, a snowflake: (id >> 23) + 1314220021721 ms (within ~2 min of taken_at).
 * Reels have no video_url in the embed: yt-dlp -g gives the mp4 (else the post URL is kept as the video URL).
 * FRAGILE: undocumented, IP rate limits; anything without data -> SnError('login_required') (REQ-04.14).
 */
import { parseHTML } from 'linkedom'
import { SnError } from '../contracts.ts'
import type { ReaderDeps, ReadOutput, RemoteMedia } from '../contracts.ts'
import { safeFetch } from './net.ts'
import { readerConfig, UA } from './config.ts'
import { isAbortLike } from './errors.ts'
import { ytdlpMediaUrl } from './ytdlp.ts'

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
export function mediaPk(code: string): bigint { return [...code.slice(0, 11)].reduce((n, ch) => n * 64n + BigInt(Math.max(0, ALPHA.indexOf(ch))), 0n) }
export function dateFromShortcode(code: string): string | null {
  const ms = Number(mediaPk(code) >> 23n) + 1314220021721
  const d = new Date(ms)
  return ms > 1314220021721 && ms < Date.now() + 86_400_000 && Number.isFinite(d.getTime()) ? d.toISOString() : null
}

export interface IgItem { kind: 'image' | 'video'; url: string | null; posterUrl: string | null; width: number | null; height: number | null; alt: string | null }
export interface IgPost { shortcode: string; username: string | null; fullName: string | null; caption: string; publishedAt: string | null; isReel: boolean; items: IgItem[] }

const bestRes = (n: any): string | null => {
  const best = (n?.display_resources ?? []).reduce((a: any, b: any) => ((b?.config_width ?? 0) > (a?.config_width ?? 0) ? b : a), null)
  return best?.src ?? n?.display_url ?? null
}

export function parseContextJson(html: string): any | null {
  const m = /"contextJSON":"((?:[^"\\]|\\.)*)"/.exec(html)
  if (!m) return null
  try { const ctx = JSON.parse(JSON.parse('"' + m[1] + '"')); return ctx?.gql_data?.shortcode_media ?? null } catch { return null }
}

export function fromShortcodeMedia(sm: any, code: string): IgPost {
  const item = (n: any): IgItem => n?.is_video
    ? { kind: 'video', url: typeof n.video_url === 'string' ? n.video_url : null, posterUrl: bestRes(n), width: n.dimensions?.width ?? null, height: n.dimensions?.height ?? null, alt: n.accessibility_caption ?? null }
    : { kind: 'image', url: bestRes(n), posterUrl: null, width: n?.dimensions?.width ?? null, height: n?.dimensions?.height ?? null, alt: n?.accessibility_caption ?? null }
  const children = sm?.edge_sidecar_to_children?.edges?.map((e: any) => item(e?.node))
  return {
    shortcode: code, username: sm?.owner?.username ?? null, fullName: sm?.owner?.full_name ?? null,
    caption: String(sm?.edge_media_to_caption?.edges?.[0]?.node?.text ?? ''),
    publishedAt: typeof sm?.taken_at_timestamp === 'number' ? new Date(sm.taken_at_timestamp * 1000).toISOString() : dateFromShortcode(code),
    isReel: sm?.product_type === 'clips',
    items: (children ?? [item(sm)]).slice(0, readerConfig.maxMediaPerPost),
  }
}

export function fromEmbedMarkup(html: string, code: string): IgPost | null {
  const { document } = parseHTML(html)
  const img = document.querySelector('img.EmbeddedMediaImage')
  const cap = document.querySelector('.Caption')
  if (!img && !cap) return null
  let caption = ''
  if (cap) {
    cap.querySelector('.CaptionUsername')?.remove()
    cap.querySelector('.CaptionComments')?.remove()
    for (const br of [...cap.querySelectorAll('br')]) br.replaceWith(document.createTextNode('\n'))
    caption = (cap.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  }
  const set = (img?.getAttribute('srcset') ?? '').split(',').map((s: string) => s.trim().split(/\s+/)).filter((x: string[]) => x[0])
    .map(([u, w]: string[]) => ({ u, w: parseInt(w) || 0 })).sort((a: any, b: any) => b.w - a.w)
  const url = set[0]?.u ?? img?.getAttribute('src') ?? null
  const isVideo = !!document.querySelector('video, .EmbeddedMediaVideo')
  return {
    shortcode: code, username: document.querySelector('.UsernameText')?.textContent?.trim() || null, fullName: null, caption,
    publishedAt: dateFromShortcode(code), isReel: false,
    items: url ? [isVideo ? { kind: 'video', url: null, posterUrl: url, width: null, height: null, alt: null } : { kind: 'image', url, posterUrl: null, width: null, height: null, alt: img?.getAttribute('alt') ?? null }] : [],
  }
}

export async function readInstagramPost(code: string, deps: ReaderDeps): Promise<IgPost> {
  const r = await safeFetch(deps.fetch, `https://www.instagram.com/p/${code}/embed/captioned/`, { signal: deps.signal, ua: UA.product, maxBytes: readerConfig.maxHtmlBytes })
  const html = r.text()
  const sm = parseContextJson(html)
  const post = sm ? fromShortcodeMedia(sm, code) : fromEmbedMarkup(html, code)
  if (!post) throw new SnError('login_required', 'Instagram did not return this post without login')
  return post
}

export async function readInstagram(code: string, postUrl: string, deps: ReaderDeps): Promise<Omit<ReadOutput, 'embed'>> {
  const p = await readInstagramPost(code, deps)
  const pageUrl = `https://www.instagram.com/${p.isReel ? 'reel' : 'p'}/${code}/`
  // videos without a URL (reels): ask yt-dlp for the mp4 when there is exactly one such item
  const missing = p.items.filter((i) => i.kind === 'video' && !i.url)
  if (missing.length === 1 && deps.tools.ytDlp) {
    try { missing[0].url = await ytdlpMediaUrl(pageUrl, deps) } catch (e) { if (isAbortLike(e)) throw e; deps.log.warn('smart-notes: yt-dlp could not resolve the reel video', String((e as Error)?.message ?? e)) }
  }
  const media: RemoteMedia[] = p.items.map((i) => ({ kind: i.kind, url: i.url ?? pageUrl, posterUrl: i.posterUrl, width: i.width, height: i.height }))
  const first = p.items[0]
  const line = p.caption.split('\n').map((s) => s.trim()).find(Boolean) ?? ''
  void postUrl
  return {
    title: line ? (line.length > 100 ? line.slice(0, 99).trimEnd() + '…' : line) : (p.username ? `@${p.username} on Instagram` : null),
    author: p.username ? (p.fullName ? `${p.fullName} (@${p.username})` : '@' + p.username) : null,
    siteName: 'Instagram', publishedAt: p.publishedAt, durationS: null,
    thumbnailUrl: first ? (first.kind === 'image' ? first.url : first.posterUrl) : null,
    text: p.caption.slice(0, readerConfig.maxTextChars),
    pages: null, segments: null, transcriptOrigin: null, media, truncated: false,
  }
}
