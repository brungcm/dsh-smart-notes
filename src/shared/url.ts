/**
 * URL classification shared by Host and Client (REQ-03.1, REQ-03.6). Pure, no I/O.
 * OWNER: lead (readers agent may extend the host lists; keep the signature).
 */
import type { Embed, SourceKind } from './types.ts'

const ARTICLE_HOSTS = [/(^|\.)medium\.com$/, /(^|\.)substack\.com$/, /(^|\.)dev\.to$/, /(^|\.)hashnode\.(dev|com)$/, /(^|\.)ghost\.io$/,
  /(^|\.)wordpress\.com$/, /(^|\.)blogspot\.com$/, /(^|\.)mirror\.xyz$/, /(^|\.)beehiiv\.com$/, /(^|\.)hackernoon\.com$/,
  /(^|\.)towardsdatascience\.com$/, /(^|\.)freecodecamp\.org$/, /(^|\.)infoq\.com$/, /(^|\.)martinfowler\.com$/,
  /(^|\.)github\.blog$/, /(^|\.)hashnode\.dev$/, /(^|\.)tumblr\.com$/, /(^|\.)livejournal\.com$/, /(^|\.)write\.as$/, /(^|\.)bearblog\.dev$/,
  /(^|\.)arstechnica\.com$/, /(^|\.)theverge\.com$/, /(^|\.)techcrunch\.com$/, /(^|\.)wired\.com$/, /^(blog|blogs|newsletter|engineering)\./]
const ARTICLE_PATH = /\/(blog|blogs|posts?|articles?|news|stories|p)\/|\/\d{4}\/\d{2}\//i

/** Returns null when raw is not a valid absolute http(s) URL with a dotted host (REQ-03.6). */
export function classifyUrl(raw: string): { kind: SourceKind; url: string; embed: Embed | null } | null {
  const s = raw.trim()
  if (!/^https?:\/\//i.test(s) || /\s/.test(s)) return null
  let u: URL
  try { u = new URL(s) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\.|^mobile\./, '')
  if (!host.includes('.') && host !== 'localhost') return null
  const url = u.toString()
  // YouTube
  if (host === 'youtu.be') { const id = u.pathname.slice(1).split('/')[0]; if (isYtId(id)) return yt(id, url) }
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v'); if (v && isYtId(v)) return yt(v, url)
    const m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname); if (m) return yt(m[1], url)
  }
  // X / Twitter
  if (host === 'x.com' || host === 'twitter.com' || host === 'fxtwitter.com' || host === 'vxtwitter.com' || host === 'fixupx.com') {
    const m = /^\/(?:[^/]+|i(?:\/web)?)\/status(?:es)?\/(\d{1,25})/.exec(u.pathname)
    if (m) return { kind: 'x', url, embed: { provider: 'x', id: m[1], url: 'https://x.com/i/status/' + m[1] } }
  }
  // Instagram
  if (host === 'instagram.com' || host === 'instagr.am') {
    const m = /^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([\w-]{5,})/.exec(u.pathname)
    if (m) return { kind: 'instagram', url, embed: { provider: 'instagram', id: m[2], url: 'https://www.instagram.com/' + (m[1] === 'p' ? 'p' : 'reel') + '/' + m[2] + '/' } }
  }
  if (ARTICLE_HOSTS.some((r) => r.test(host)) || ARTICLE_PATH.test(u.pathname)) return { kind: 'article', url, embed: null }
  return { kind: 'web', url, embed: null }
}
function isYtId(id: string | undefined): id is string { return !!id && /^[\w-]{11}$/.test(id) }
function yt(id: string, url: string) { return { kind: 'youtube' as const, url, embed: { provider: 'youtube' as const, id, url: 'https://www.youtube.com/watch?v=' + id } } }

/** Finds http(s) URLs in free text (paste handling). */
export function findUrls(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)].map((m) => m[0].replace(/[.,;:!?]+$/, '')).filter((u) => classifyUrl(u) !== null)
}