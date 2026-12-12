/** Radial mind-map layout (REQ-09.5) used by the React view and the HTML export. Pure. */
export interface MindInput { center: string; branches: { label: string; children: { label: string }[] }[] }
export interface MindNode { id: string; x: number; y: number; w: number; h: number; lines: string[]; level: 0 | 1 | 2; branch: number; full: string }
export interface MindEdge { from: string; to: string; x1: number; y1: number; x2: number; y2: number; level: 1 | 2 }
export interface MindLayout { width: number; height: number; nodes: MindNode[]; edges: MindEdge[] }

const CHAR_W = 7.2
const LINE_H = 18

/** Wraps a label into at most maxLines lines of about maxChars characters, ellipsis when cut. CJK wraps per character. */
export function wrapLabel(label: string, maxChars: number, maxLines: number): string[] {
  const s = label.replace(/\s+/g, ' ').trim()
  if (!s) return ['']
  const cjk = /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(s)
  const units = cjk ? Array.from(s) : s.split(' ')
  const joiner = cjk ? '' : ' '
  const lines: string[] = []
  let cur = ''
  let i = 0
  for (; i < units.length; i++) {
    const u = units[i]
    const unitLen = cjk ? 2 : u.length
    const curLen = cjk ? Array.from(cur).length * 2 : cur.length
    if (cur && curLen + (cjk ? 0 : 1) + unitLen > maxChars) {
      lines.push(cur); cur = ''
      if (lines.length === maxLines) break
    }
    cur = cur ? cur + joiner + u : u.length > maxChars && !cjk ? u.slice(0, maxChars - 1) + '…' : u
  }
  if (lines.length < maxLines && cur) { lines.push(cur); cur = '' }
  if (i < units.length || cur) {
    const lastLine = lines[lines.length - 1] ?? ''
    lines[lines.length - 1] = (lastLine.length > maxChars - 1 ? lastLine.slice(0, maxChars - 1) : lastLine) + '…'
  }
  return lines
}

function box(lines: string[], padX: number, padY: number): { w: number; h: number } {
  const longest = Math.max(...lines.map((l) => Array.from(l).reduce((n, ch) => n + (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 2 : 1), 0)))
  return { w: Math.round(longest * CHAR_W + padX * 2), h: lines.length * LINE_H + padY * 2 }
}

export function layoutMindmap(m: MindInput): MindLayout {
  const branches = m.branches.slice(0, 10)
  const nb = Math.max(1, branches.length)
  const maxKids = Math.max(1, ...branches.map((b) => Math.min(6, b.children.length)))
  const r1 = 150 + nb * 8
  const r2 = r1 + 120 + maxKids * 10
  const nodes: MindNode[] = []
  const edges: MindEdge[] = []
  const cl = wrapLabel(m.center, 18, 3)
  const cb = box(cl, 16, 12)
  nodes.push({ id: 'c', x: 0, y: 0, w: cb.w, h: cb.h, lines: cl, level: 0, branch: -1, full: m.center })
  branches.forEach((b, bi) => {
    const a = -Math.PI / 2 + (2 * Math.PI * bi) / nb
    const bx = Math.cos(a) * r1
    const by = Math.sin(a) * r1 * 0.78
    const bl = wrapLabel(b.label, 16, 2)
    const bb = box(bl, 12, 8)
    const bid = 'b' + bi
    nodes.push({ id: bid, x: bx, y: by, w: bb.w, h: bb.h, lines: bl, level: 1, branch: bi, full: b.label })
    edges.push({ from: 'c', to: bid, x1: 0, y1: 0, x2: bx, y2: by, level: 1 })
    const kids = b.children.slice(0, 6)
    const spread = Math.min(Math.PI / 2.2, (2 * Math.PI) / nb * 0.8)
    kids.forEach((k, ki) => {
      const ka = kids.length === 1 ? a : a - spread / 2 + (spread * ki) / (kids.length - 1)
      const kx = Math.cos(ka) * r2
      const ky = Math.sin(ka) * r2 * 0.78 + (kids.length > 3 ? (ki % 2 ? 14 : -14) : 0)
      const kl = wrapLabel(k.label, 16, 2)
      const kb = box(kl, 10, 6)
      const kid = bid + '-' + ki
      nodes.push({ id: kid, x: kx, y: ky, w: kb.w, h: kb.h, lines: kl, level: 2, branch: bi, full: k.label })
      edges.push({ from: bid, to: kid, x1: bx, y1: by, x2: kx, y2: ky, level: 2 })
    })
  })
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.x - n.w / 2); maxX = Math.max(maxX, n.x + n.w / 2)
    minY = Math.min(minY, n.y - n.h / 2); maxY = Math.max(maxY, n.y + n.h / 2)
  }
  const pad = 16
  const dx = pad - minX, dy = pad - minY
  for (const n of nodes) { n.x = Math.round(n.x + dx); n.y = Math.round(n.y + dy) }
  for (const e of edges) { e.x1 = Math.round(e.x1 + dx); e.y1 = Math.round(e.y1 + dy); e.x2 = Math.round(e.x2 + dx); e.y2 = Math.round(e.y2 + dy) }
  return { width: Math.ceil(maxX - minX + pad * 2), height: Math.ceil(maxY - minY + pad * 2), nodes, edges }
}
