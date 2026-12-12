import { mdTable } from './htmltext.ts'

/** Bytes -> string: BOM aware, UTF-8 first, Windows-1252 fallback. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3))
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2))
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1252').decode(b) }
}

/** RFC 4180 CSV (quotes, escaped quotes, CRLF), delimiter auto-detected among , ; tab |. */
export function parseCsv(text: string, maxRows: number): { rows: string[][]; truncated: boolean } {
  const sample = text.slice(0, 20_000).split(/\r?\n/).slice(0, 20)
  const delims = [',', ';', '\t', '|']
  const score = (d: string) => { const counts = sample.filter(Boolean).map((l) => l.split(d).length - 1); return counts.length && counts.every((c) => c === counts[0]) ? counts[0] * 10 : counts.reduce((a, c) => a + c, 0) / Math.max(1, counts.length) }
  const delim = delims.reduce((a, d) => (score(d) > score(a) ? d : a), ',')
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false, i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue } q = false; i++; continue }
      cell += c; i++; continue
    }
    if (c === '"' && cell === '') { q = true; i++; continue }
    if (c === delim) { row.push(cell); cell = ''; i++; continue }
    if (c === '\n' || c === '\r') {
      row.push(cell); cell = ''
      if (row.some((x) => x !== '')) rows.push(row)
      row = []
      if (c === '\r' && text[i + 1] === '\n') i++
      i++
      if (rows.length > maxRows) return { rows: rows.slice(0, maxRows + 1), truncated: true }
      continue
    }
    cell += c; i++
  }
  row.push(cell)
  if (row.some((x) => x !== '')) rows.push(row)
  return rows.length > maxRows + 1 ? { rows: rows.slice(0, maxRows + 1), truncated: true } : { rows, truncated: false }
}

export function csvToMarkdown(text: string, maxRows: number, maxCols: number): { text: string; truncated: boolean } {
  const { rows, truncated } = parseCsv(text, maxRows)
  const md = mdTable(rows, maxCols)
  const wide = rows.some((r) => r.length > maxCols)
  return { text: md + (truncated ? `\n\n[Only the first ${maxRows} rows are included.]` : ''), truncated: truncated || wide }
}
