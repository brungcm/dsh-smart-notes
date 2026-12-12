/**
 * Wikilinks (REQ-10.4, 10.11). The store keeps [[id|Title]]; the editor shows [[Title]] and keeps a title -> id map.
 * Pure.
 */
const STORED = /\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g
const SHOWN = /\[\[([^\]|\n]+)\]\]/g

export function toDisplay(body: string): { text: string; map: Record<string, string> } {
  const map: Record<string, string> = {}
  const text = body.replace(STORED, (_m, id: string, title: string) => { map[title] = id; return '[[' + title + ']]' })
  return { text, map }
}

export function toStored(text: string, map: Record<string, string>): string {
  return text.replace(SHOWN, (m, title: string) => (Object.prototype.hasOwnProperty.call(map, title) ? '[[' + map[title] + '|' + title + ']]' : m))
}

/** The open [[ query before the caret, or null. */
export function openLinkQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const i = before.lastIndexOf('[[')
  if (i < 0) return null
  const q = before.slice(i + 2)
  if (q.includes(']]') || q.includes('\n') || q.length > 80) return null
  return { start: i, query: q }
}

/** Replaces the open [[query at caret with [[Title]]; returns the new text and caret. */
export function insertLink(text: string, caret: number, title: string): { text: string; caret: number } {
  const open = openLinkQuery(text, caret)
  if (!open) return { text, caret }
  const after = text.slice(caret)
  const rest = after.startsWith(']]') ? after.slice(2) : after
  const ins = '[[' + title + ']]'
  return { text: text.slice(0, open.start) + ins + rest, caret: open.start + ins.length }
}

export type BodyPart = { kind: 'text'; text: string } | { kind: 'link'; id: string | null; title: string } | { kind: 'url'; url: string }

/** Splits stored body text into text, wikilinks and URLs for read-only rendering. */
export function parseBody(body: string): BodyPart[] {
  const out: BodyPart[] = []
  const pushText = (text: string) => { const last = out[out.length - 1]; if (last && last.kind === 'text') last.text += text; else out.push({ kind: 'text', text }) }
  const re = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]|https?:\/\/[^\s<>"')\]]+/g
  let last = 0
  for (const m of body.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) pushText(body.slice(last, i))
    if (m[0].startsWith('[[')) out.push(m[2] !== undefined ? { kind: 'link', id: m[1], title: m[2] } : { kind: 'link', id: null, title: m[1] })
    else {
      const url = m[0].replace(/[.,;:!?]+$/, '')
      out.push({ kind: 'url', url })
      if (url.length < m[0].length) pushText(m[0].slice(url.length))
    }
    last = i + m[0].length
  }
  if (last < body.length) pushText(body.slice(last))
  return out
}