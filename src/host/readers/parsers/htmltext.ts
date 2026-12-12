/** DOM -> readable markdown-ish text (headings, lists, tables, code blocks). Works on linkedom documents. */
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed', 'button', 'select', 'input', 'textarea', 'form', 'head', 'title', 'meta', 'link'])
const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'blockquote', 'ul', 'ol', 'dl', 'dt', 'dd',
  'figure', 'figcaption', 'hr', 'address', 'details', 'summary', 'body', 'html', 'center', 'fieldset', 'caption'])

export function mdTable(rows: string[][], maxCols = 50): string {
  const clean = (c: string) => c.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim().slice(0, 300)
  const width = Math.min(maxCols, Math.max(0, ...rows.map((r) => r.length)))
  if (!rows.length || !width) return ''
  const norm = rows.map((r) => Array.from({ length: width }, (_, i) => clean(r[i] ?? '')))
  const line = (r: string[]) => '| ' + r.join(' | ') + ' |'
  return [line(norm[0]), '| ' + norm[0].map(() => '---').join(' | ') + ' |', ...norm.slice(1).map(line)].join('\n')
}

export function htmlToText(root: any, maxChars = 1_000_000): string {
  const blocks: { kind: 'p' | 'li'; text: string }[] = []
  let buf = ''
  let prefix = ''
  let total = 0
  const flush = (kind: 'p' | 'li' = 'p') => {
    const t = buf.replace(/[ \t\f\v\r]+/g, ' ').replace(/ *\n */g, '\n').trim()
    buf = ''
    if (!t || total > maxChars) return
    blocks.push({ kind: prefix ? 'li' : kind, text: prefix + t })
    total += t.length
    if (prefix) prefix = prefix.replace(/- $/, '  ')
  }
  const walk = (node: any, depth: number, listDepth: number, quote: boolean): void => {
    if (depth > 300 || total > maxChars) return
    for (const child of [...(node?.childNodes ?? [])]) {
      if (child.nodeType === 3) { buf += child.textContent ?? ''; continue }
      if (child.nodeType !== 1) continue
      const tag = String(child.tagName ?? '').toLowerCase()
      if (SKIP.has(tag)) continue
      if (child.getAttribute?.('aria-hidden') === 'true' || child.hasAttribute?.('hidden')) continue
      const h = /^h([1-6])$/.exec(tag)
      if (h) { flush(); buf = '#'.repeat(Number(h[1])) + ' ' + (child.textContent ?? ''); flush(); continue }
      if (tag === 'br') { buf += '\n'; continue }
      if (tag === 'pre') { flush(); const code = String(child.textContent ?? '').replace(/\n+$/, ''); if (code.trim()) { blocks.push({ kind: 'p', text: '```\n' + code.slice(0, 50_000) + '\n```' }); total += code.length } continue }
      if (tag === 'table') {
        flush()
        const rows = [...child.querySelectorAll('tr')].slice(0, 2000).map((tr: any) => [...tr.children].filter((c: any) => /^(td|th)$/i.test(c.tagName)).map((c: any) => String(c.textContent ?? '')))
        const md = mdTable(rows.filter((r: string[]) => r.length))
        if (md) { blocks.push({ kind: 'p', text: md }); total += md.length }
        continue
      }
      if (tag === 'img') { const alt = child.getAttribute?.('alt'); if (alt && alt.trim().length > 3) { flush(); buf = '[Image: ' + alt.trim() + ']'; flush() } continue }
      if (tag === 'li') {
        flush()
        const save = prefix
        prefix = '  '.repeat(Math.max(0, listDepth - 1)) + '- '
        walk(child, depth + 1, listDepth, quote)
        flush('li')
        prefix = save
        continue
      }
      if (BLOCK.has(tag)) {
        flush()
        const isList = tag === 'ul' || tag === 'ol'
        if (tag === 'blockquote') { const before = blocks.length; walk(child, depth + 1, listDepth, true); flush(); for (let i = before; i < blocks.length; i++) blocks[i].text = blocks[i].text.split('\n').map((l) => '> ' + l).join('\n'); continue }
        walk(child, depth + 1, isList ? listDepth + 1 : listDepth, quote)
        flush()
        continue
      }
      walk(child, depth + 1, listDepth, quote)   // inline element
    }
  }
  walk(root, 0, 0, false)
  flush()
  let out = ''
  for (let i = 0; i < blocks.length; i++) {
    if (i) out += blocks[i].kind === 'li' && blocks[i - 1].kind === 'li' ? '\n' : '\n\n'
    out += blocks[i].text
  }
  return out.slice(0, maxChars)
}
