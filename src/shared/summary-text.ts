/**
 * Plain text of a summary, used for word counts (REQ-06.4) and search (REQ-02.7). Browser- and Node-safe.
 */
import type { FrameworkBody, OutlineItem, Summary } from './types.ts'

function outlineLines(items: OutlineItem[], out: string[], depth: number): void {
  if (depth > 8) return
  for (const it of items) {
    out.push(it.text)
    if (it.children?.length) outlineLines(it.children, out, depth + 1)
  }
}

/** Text of the "Summary" section (the framework body) as lines joined by newlines. */
export function summaryBodyText(body: FrameworkBody): string {
  const out: string[] = []
  switch (body.kind) {
    case 'cornell':
      for (const r of body.rows) { out.push(r.cue); for (const n of r.notes) out.push(n.text) }
      out.push(body.summary)
      break
    case 'outline':
      outlineLines(body.items, out, 0)
      break
    case 'mindmap':
      out.push(body.center)
      for (const b of body.branches) { out.push(b.label); for (const c of b.children) out.push(c.label) }
      break
    case 'charting':
      out.push(body.columns.join(' '))
      for (const r of body.rows) out.push([r.label, ...r.cells].join(' '))
      break
    case 'sentence':
      for (const l of body.lines) out.push(l.text)
      break
    case 'boxing':
      for (const b of body.boxes) { out.push(b.label); for (const p of b.points) out.push(p.text) }
      break
    case 'zettelkasten':
      for (const c of body.cards) { out.push(c.title); out.push(c.text) }
      break
  }
  return out.filter((s) => typeof s === 'string' && s.trim() !== '').join('\n')
}

/** Every readable text of a summary (executive, body, objective, visuals, keywords) for search indexing. */
export function summaryText(s: Summary): string {
  const out = [s.executive, summaryBodyText(s.body)]
  if (s.objective) { out.push(s.objective.note); for (const p of s.objective.points) out.push(p.text) }
  for (const v of s.visuals) {
    out.push(v.title)
    if (v.kind === 'chart') out.push(v.labels.join(' '))
    else {
      out.push(v.alt)
      if (v.fallback.kind === 'list') out.push(v.fallback.items.join('\n'))
      else out.push(v.fallback.columns.join(' '), ...v.fallback.rows.map((r) => r.join(' ')))
    }
  }
  out.push(s.keywords.join(' '), s.entities.join(' '))
  return out.filter((x) => x && x.trim() !== '').join('\n')
}
