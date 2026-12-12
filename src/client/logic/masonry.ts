/** Masonry layout (NFR-02, plan D22): column count from the width and shortest-column placement that keeps left-to-right order. Pure. */

/** 1 column below 600 px, 2 from 600, 3 from 1,024 and 4 from 1,440 (NFR-02). */
export function columnCount(width: number): number {
  return width >= 1440 ? 4 : width >= 1024 ? 3 : width >= 600 ? 2 : 1
}

/**
 * Places items in order: each goes to the currently shortest column, ties go to the leftmost one.
 * The first row therefore reads left to right like Google Keep, and reading order stays the input order.
 * Returns the item indexes per column.
 */
export function assignColumns(heights: number[], cols: number, gap = 0): number[][] {
  const n = Math.max(1, Math.floor(cols))
  const out: number[][] = Array.from({ length: n }, () => [])
  const h: number[] = new Array(n).fill(0)
  heights.forEach((height, i) => {
    let best = 0
    for (let c = 1; c < n; c++) if (h[c] < h[best]) best = c
    out[best].push(i)
    h[best] += (Number.isFinite(height) ? height : 0) + gap
  })
  return out
}

export interface CardShape { title: string; excerpt: string; thumbnail: string | null; labels: string[]; checklist: { text: string }[] | null; kinds: string[] }

/** Height estimate used before a card is measured (keeps the first paint stable). */
export function estimateCardHeight(c: CardShape, colWidth = 280): number {
  const charsPerLine = Math.max(20, Math.floor((colWidth - 32) / 7.2))
  let h = 32
  if (c.thumbnail) h += Math.round((colWidth - 24) * 0.5625) + 12
  if (c.title) h += 22 * Math.min(3, Math.ceil(c.title.length / (charsPerLine * 0.85))) + 6
  if (c.checklist && c.checklist.length) h += Math.min(5, c.checklist.length) * 24
  else if (c.excerpt) h += 19 * Math.min(3, Math.ceil(c.excerpt.length / charsPerLine))
  if (c.kinds.length || c.labels.length) h += 34
  return h
}
