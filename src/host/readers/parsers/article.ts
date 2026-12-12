/** Article / web page extraction: Mozilla Readability on linkedom, metadata from JSON-LD and OpenGraph (REQ-04.2). */
import { parseHTML } from 'linkedom'
import { Readability } from '@mozilla/readability'
import { htmlToText } from './htmltext.ts'
import { capText, emptyDoc, isoOrNull } from './types.ts'
import type { ParseCaps, ParsedDoc } from './types.ts'

const flat = (x: any): any[] => Array.isArray(x) ? x.flatMap(flat) : x && typeof x === 'object' ? [x, ...flat(x['@graph'] ?? [])] : []
const isArticle = (o: any) => ([] as any[]).concat(o?.['@type'] ?? []).some((t) => /Article|BlogPosting|NewsArticle|Report|TechArticle|SocialMediaPosting|Posting/.test(String(t)))
const names = (a: any): string[] => ([] as any[]).concat(a ?? []).map((x) => (typeof x === 'string' ? x : x?.name)).filter((x) => typeof x === 'string' && x.trim())

const JUNK = [/^\d+\s+min read/i, /^Press enter or click to view image in full size$/i, /^(Listen|Share|Follow|--|Sign up|Sign in|Member-only story)$/i]

export function extractArticle(html: string, url: string, caps: ParseCaps): ParsedDoc {
  const doc = emptyDoc()
  const { document } = parseHTML(html)
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 30)
    .flatMap((s: any) => { try { return flat(JSON.parse(String(s.textContent ?? '').slice(0, 1_000_000))) } catch { return [] } })
  const art: any = ld.find(isArticle) ?? {}
  const meta = (n: string): string | null => {
    const el = document.querySelector(`meta[property="${n}"]`) ?? document.querySelector(`meta[name="${n}"]`)
    const v = el?.getAttribute('content')
    return v && v.trim() ? v.trim() : null
  }
  const abs = (u: string | null) => { if (!u) return null; try { const x = new URL(u, url); return /^https?:$/.test(x.protocol) ? x.toString() : null } catch { return null } }
  doc.title = (typeof art.headline === 'string' && art.headline.trim()) || meta('og:title') || meta('twitter:title') || (document.title || '').trim() || null
  doc.author = names(art.author).join(', ') || meta('author') || meta('article:author') || meta('twitter:creator') || null
  if (doc.author && /^https?:/.test(doc.author)) doc.author = null
  doc.publishedAt = isoOrNull(art.datePublished) ?? isoOrNull(meta('article:published_time')) ?? isoOrNull(meta('og:published_time'))
    ?? isoOrNull(meta('date')) ?? isoOrNull(document.querySelector('time[datetime]')?.getAttribute('datetime') ?? null)
  doc.siteName = meta('og:site_name') ?? (typeof art.publisher?.name === 'string' ? art.publisher.name : null)
  doc.image = abs(meta('og:image') ?? (typeof art.image === 'string' ? art.image : art.image?.url ?? null))
  doc.lang = document.documentElement?.getAttribute('lang') || null
  doc.partial = art.isAccessibleForFree === false || String(art.isAccessibleForFree).toLowerCase() === 'false'
    || html.includes('"audience":"only_paid"') || html.includes('Member-only story')

  const { document: d2 } = parseHTML(html)          // Readability mutates its document
  let text = ''
  try {
    const r = new Readability(d2 as any, { charThreshold: 300, keepClasses: false }).parse()
    if (r?.content) {
      const { document: d3 } = parseHTML('<!doctype html><html><body>' + r.content + '</body></html>')
      text = htmlToText(d3.body, caps.maxTextChars + 1)
      if (!doc.author && r.byline) doc.author = r.byline.trim()
      if (!doc.title && r.title) doc.title = r.title.trim()
    }
  } catch { /* fall back below */ }
  if (text.trim().length < 200) {
    const { document: d4 } = parseHTML(html)
    for (const el of [...d4.querySelectorAll('nav, header, footer, aside, [role=navigation], [role=banner], [role=contentinfo]')]) el.remove()
    const fb = htmlToText(d4.querySelector('main, article') ?? d4.body ?? d4, caps.maxTextChars + 1)
    if (fb.trim().length > text.trim().length) text = fb
  }
  text = text.split('\n').filter((l) => !JUNK.some((re) => re.test(l.trim()))).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const [t, cut] = capText(text, caps.maxTextChars)
  doc.text = t
  doc.truncated = cut
  return doc
}
