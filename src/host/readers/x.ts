/**
 * X post reader (REQ-04.3, 04.14). See research/extraction.md §2.
 * 1. cdn.syndication.twimg.com/tweet-result (token = ((id/1e15)*PI).toString(36) without 0s and dots): text, author,
 *    date, every media item in order (photos ?name=orig, best mp4 for videos/GIFs), quoted post.
 * 2. Long posts (note_tweet) are truncated there: guest-token GraphQL TweetResultByRestId for the full text.
 *    FRAGILE (public web bearer, rotating queryId); any failure keeps the truncated text and sets truncated=true.
 */
import { SnError } from '../contracts.ts'
import type { ReaderDeps, ReadOutput, RemoteMedia } from '../contracts.ts'
import { safeFetch } from './net.ts'
import { readerConfig, UA } from './config.ts'
import { isAbortLike } from './errors.ts'

export const syndicationToken = (id: string) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
export const X_GRAPHQL_QUERY_ID = '2ICDjqPd81tulZcYrtpTuQ'
const GQL_FEATURES = { creator_subscriptions_tweet_preview_api_enabled: true, tweetypie_unmention_optimization_enabled: true,
  responsive_web_edit_tweet_api_enabled: true, graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true, longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: false, tweet_awards_web_tipping_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true, standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true, longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true, responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false, responsive_web_media_download_video_enabled: false,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true, responsive_web_enhance_cards_enabled: false }

export const decodeEntities = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
export function fullPhotoUrl(u0: string): string {
  try {
    const u = new URL(u0)
    // Only preserve a real media extension. A dotted host or extensionless path
    // must use jpg instead of turning the whole filename into the format value.
    const match = /\.([a-z0-9]{2,5})$/i.exec(u.pathname)
    const ext = (match?.[1] ?? 'jpg').toLowerCase()
    if (match) u.pathname = u.pathname.slice(0, -match[0].length)
    u.search = '?format=' + ext + '&name=orig'
    return u.toString()
  } catch { return u0 }
}
function bestMp4(m: any): string | null {
  const v = (m?.video_info?.variants ?? []).filter((x: any) => x?.content_type === 'video/mp4' && typeof x.url === 'string')
    .sort((a: any, b: any) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
  return v[0]?.url ?? null
}

export interface XPost {
  id: string; url: string; name: string | null; handle: string | null; createdAt: string | null; lang: string | null
  text: string; textTruncated: boolean
  media: (RemoteMedia & { durationMs: number | null; alt: string | null })[]
  card: { title: string | null; url: string | null } | null
  quoted: XPost | null
}

/** Throws SnError('not_found' | 'login_required') for missing posts and tombstones. */
export function normalizeSyndication(t: any): XPost {
  if (!t || typeof t !== 'object' || (!t.id_str && !t.__typename)) throw new SnError('not_found', 'post not found')
  if (t.__typename === 'TweetTombstone' || !t.id_str) {
    const msg: string = t?.tombstone?.text?.text ?? ''
    if (/deleted|doesn.t exist|does not exist/i.test(msg)) throw new SnError('not_found', msg)
    throw new SnError('login_required', msg || 'post not visible without login')
  }
  let text: string = typeof t.text === 'string' ? t.text : ''
  for (const u of t.entities?.urls ?? []) if (u?.url && u?.expanded_url) text = text.split(u.url).join(u.expanded_url)
  for (const m of t.entities?.media ?? []) if (m?.url) text = text.split(m.url).join('')
  const media = ((t.mediaDetails ?? []) as any[]).slice(0, readerConfig.maxMediaPerPost).map((m) => {
    const w = Number(m?.original_info?.width) || null, h = Number(m?.original_info?.height) || null
    if (m?.type === 'photo') return { kind: 'image' as const, url: fullPhotoUrl(m.media_url_https), posterUrl: null, width: w, height: h, durationMs: null, alt: m.ext_alt_text ?? null }
    const hls = (m?.video_info?.variants ?? []).find((v: any) => v?.content_type === 'application/x-mpegURL')?.url ?? null
    return { kind: 'video' as const, url: bestMp4(m) ?? hls ?? m.media_url_https, posterUrl: m.media_url_https ?? null, width: w, height: h,
      durationMs: Number(m?.video_info?.duration_millis) || null, alt: m.ext_alt_text ?? null }
  }).filter((m) => typeof m.url === 'string')
  let quoted: XPost | null = null
  if (t.quoted_tweet) { try { quoted = normalizeSyndication(t.quoted_tweet) } catch { quoted = null } }
  const created = t.created_at ? new Date(t.created_at) : null
  return {
    id: String(t.id_str), url: `https://x.com/${t.user?.screen_name ?? 'i'}/status/${t.id_str}`,
    name: t.user?.name ?? null, handle: t.user?.screen_name ?? null,
    createdAt: created && Number.isFinite(created.getTime()) ? created.toISOString() : null, lang: t.lang ?? null,
    text: decodeEntities(text).trim(), textTruncated: !!t.note_tweet,
    media, card: t.card ? { title: t.card?.binding_values?.title?.string_value ?? null, url: t.card?.url ?? null } : null, quoted,
  }
}

export async function fetchSyndication(id: string, deps: ReaderDeps): Promise<any> {
  const u = new URL('https://cdn.syndication.twimg.com/tweet-result')
  u.searchParams.set('id', id); u.searchParams.set('lang', 'en'); u.searchParams.set('token', syndicationToken(id))
  const r = await safeFetch(deps.fetch, u.toString(), { signal: deps.signal, ua: UA.product, maxBytes: readerConfig.maxJsonBytes, headers: { accept: 'application/json' } })
  return r.json() ?? {}
}

/** Full text of a long post (and of its quoted post) via guest GraphQL; null when unavailable. */
export async function fetchFullText(id: string, deps: ReaderDeps): Promise<{ text: string; quotedText: string | null } | null> {
  const BEARER = process.env.DSH_SMART_NOTES_X_BEARER?.trim()
  if (!BEARER) return null
  const ga = await safeFetch(deps.fetch, 'https://api.x.com/1.1/guest/activate.json', { signal: deps.signal, method: 'POST', ua: UA.browser, maxBytes: 64 * 1024, headers: { authorization: 'Bearer ' + BEARER } })
  const gt = ga.json()?.guest_token
  if (typeof gt !== 'string') return null
  const u = new URL(`https://x.com/i/api/graphql/${X_GRAPHQL_QUERY_ID}/TweetResultByRestId`)
  u.searchParams.set('variables', JSON.stringify({ tweetId: id, withCommunity: false, includePromotedContent: false, withVoice: false }))
  u.searchParams.set('features', JSON.stringify(GQL_FEATURES))
  u.searchParams.set('fieldToggles', JSON.stringify({ withArticleRichContentState: false }))
  const r = await safeFetch(deps.fetch, u.toString(), { signal: deps.signal, ua: UA.browser, maxBytes: readerConfig.maxJsonBytes,
    headers: { authorization: 'Bearer ' + BEARER, 'x-guest-token': gt, 'x-twitter-active-user': 'yes', 'x-twitter-client-language': 'en' } })
  let res = r.json()?.data?.tweetResult?.result
  if (res?.__typename === 'TweetWithVisibilityResults') res = res.tweet
  if (res?.__typename !== 'Tweet' || !res.legacy) return null
  const full = (t: any): string => {
    const note = t?.note_tweet?.note_tweet_results?.result
    let s: string = note?.text ?? t?.legacy?.full_text ?? ''
    for (const u2 of (note?.entity_set?.urls ?? t?.legacy?.entities?.urls ?? [])) if (u2?.url && u2?.expanded_url) s = s.split(u2.url).join(u2.expanded_url)
    for (const m of t?.legacy?.extended_entities?.media ?? []) if (m?.url) s = s.split(m.url).join('')
    return decodeEntities(s).trim()
  }
  let q = res.quoted_status_result?.result
  if (q?.__typename === 'TweetWithVisibilityResults') q = q.tweet
  return { text: full(res), quotedText: q?.__typename === 'Tweet' ? full(q) : null }
}

export async function readXPostData(id: string, deps: ReaderDeps): Promise<XPost> {
  const post = normalizeSyndication(await fetchSyndication(id, deps))
  if (post.textTruncated || post.quoted?.textTruncated) {
    try {
      const f = await fetchFullText(id, deps)
      if (f?.text) { post.text = f.text; post.textTruncated = false }
      if (f?.quotedText && post.quoted) { post.quoted.text = f.quotedText; post.quoted.textTruncated = false }
    } catch (e) {
      if (isAbortLike(e)) throw e
      deps.log.warn('smart-notes: X full-text lookup failed (keeping truncated text)', String((e as Error)?.message ?? e))
    }
  }
  return post
}

function firstLine(s: string, n = 100): string | null {
  const l = s.split('\n').map((x) => x.trim()).find(Boolean)
  if (!l) return null
  return l.length > n ? l.slice(0, n - 1).trimEnd() + '…' : l
}

export async function readX(id: string, deps: ReaderDeps): Promise<Omit<ReadOutput, 'embed'>> {
  const p = await readXPostData(id, deps)
  const parts = [p.text]
  if (p.card?.url || p.card?.title) parts.push(`[Link card] ${p.card.title ?? ''} ${p.card.url ?? ''}`.trim())
  if (p.quoted) parts.push(`[Quoted post by ${p.quoted.name ?? ''} (@${p.quoted.handle ?? ''})${p.quoted.createdAt ? ', ' + p.quoted.createdAt.slice(0, 10) : ''}]\n${p.quoted.text}`)
  const media: RemoteMedia[] = [...p.media, ...(p.quoted?.media ?? [])].slice(0, readerConfig.maxMediaPerPost)
    .map(({ kind, url, posterUrl, width, height }) => ({ kind, url, posterUrl, width, height }))
  const videos = p.media.filter((m) => m.kind === 'video')
  const first = media[0]
  return {
    title: firstLine(p.text) ?? (p.name ? `${p.name} on X` : null),
    author: p.name ? `${p.name} (@${p.handle})` : p.handle ? '@' + p.handle : null,
    siteName: 'X', publishedAt: p.createdAt,
    durationS: videos.length === 1 && videos[0].durationMs ? Math.round(videos[0].durationMs / 1000) : null,
    thumbnailUrl: first ? (first.kind === 'image' ? first.url : first.posterUrl) : null,
    text: parts.filter(Boolean).join('\n\n').slice(0, readerConfig.maxTextChars),
    pages: null, segments: null, transcriptOrigin: null, media,
    truncated: p.textTruncated || !!p.quoted?.textTruncated,
  }
}
