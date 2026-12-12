/**
 * Export HTML builder (REQ-13.3): one self-contained document. No scripts, no external stylesheets, fonts or images:
 * CSS is inline with token values resolved by the caller, charts arrive as PNG data URLs, diagrams as inline SVG,
 * images as data URLs. Pure (string in, string out) so it is unit-tested.
 */
import type { Cite, FrameworkBody, Note, NoteContent, OutlineItem, Relation, Tip, Visual } from '../../shared/types.ts'
import type { Key, Vars } from '../i18n/index.ts'
import { layoutMindmap } from './mindmap.ts'
import { formatTimestamp } from './time.ts'
import { parseBody } from './wikilinks.ts'

export interface ExportInput {
  t: (key: Key, vars?: Vars) => string
  intl: string
  note: Note
  content: NoteContent[]
  relations: Relation[]
  tips: Tip[]
  /** CSS custom property name -> resolved value, e.g. { '--sn-ink': 'rgb(15, 17, 21)' }. */
  tokens: Record<string, string>
  /** Visual index -> PNG data URL of the rendered chart. */
  charts: Record<number, string>
  /** Image reference (as in Note: 'file?sha=…' or https URL) -> data URL. Unlisted images are left out. */
  images: Record<string, string>
  generatedAt: string
}

export function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
const safeHref = (u: string | null): string | null => (u && /^https?:\/\//i.test(u) ? u : null)
const token = (v: string) => v.replace(/[;{}<>]/g, '').trim()

/** Removes anything executable or remote from an SVG string (the Host already sanitized it; this is defence in depth). */
export function inertSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
}

function citeText(t: ExportInput['t'], c: Cite, sources: Note['sources']): string {
  const n = c.sourceId ? sources.findIndex((s) => s.id === c.sourceId) : -1
  const prefix = sources.length > 1 && n >= 0 ? (n + 1) + ' · ' : ''
  const l = c.loc
  const s = l.kind === 'time' ? formatTimestamp(l.ms) : l.kind === 'page' ? t('cite.page', { n: l.page }) : l.kind === 'section' ? l.label
    : l.kind === 'media' ? t('cite.media', { n: l.index + 1 }) : t('cite.body')
  return prefix + s
}
function cites(i: ExportInput, cs: Cite[]): string {
  if (!cs.length) return ''
  return ' <span class="cites">' + cs.map((c) => '<span class="cite">' + esc(citeText(i.t, c, i.note.sources)) + '</span>').join('') + '</span>'
}

function outline(i: ExportInput, items: OutlineItem[], depth = 0): string {
  if (!items.length || depth > 6) return ''
  return '<ul>' + items.map((it) => '<li><span dir="auto">' + esc(it.text) + '</span>' + cites(i, it.cites) + outline(i, it.children, depth + 1) + '</li>').join('') + '</ul>'
}

export function frameworkHtml(i: ExportInput, b: FrameworkBody): string {
  const t = i.t
  switch (b.kind) {
    case 'cornell':
      return '<div class="cornell"><div class="cornell-head"><span>' + esc(t('cornell.cues')) + '</span><span>' + esc(t('cornell.notes')) + '</span></div>' +
        b.rows.map((r) => '<div class="cornell-row"><div class="cue" dir="auto">' + esc(r.cue) + '</div><div><ul>' +
          r.notes.map((n) => '<li dir="auto">' + esc(n.text) + cites(i, n.cites) + '</li>').join('') + '</ul></div></div>').join('') +
        '<div class="cornell-sum"><strong>' + esc(t('cornell.summary')) + '</strong><p dir="auto">' + esc(b.summary) + '</p></div></div>'
    case 'outline': return '<div class="outline">' + outline(i, b.items) + '</div>'
    case 'mindmap': return mindmapSvg(b)
    case 'charting':
      return '<div class="table-wrap"><table><thead><tr>' + b.columns.map((c) => '<th dir="auto">' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
        b.rows.map((r) => '<tr><th dir="auto">' + esc(r.label) + cites(i, r.cites) + '</th>' + r.cells.map((c) => '<td dir="auto">' + esc(c) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>'
    case 'sentence': return '<ol class="sentences">' + b.lines.map((l) => '<li dir="auto">' + esc(l.text) + cites(i, l.cites) + '</li>').join('') + '</ol>'
    case 'boxing':
      return '<div class="boxes">' + b.boxes.map((x) => '<div class="box"><div class="box-label" dir="auto">' + esc(x.label) + '</div><ul>' +
        x.points.map((p) => '<li dir="auto">' + esc(p.text) + cites(i, p.cites) + '</li>').join('') + '</ul></div>').join('') + '</div>'
    case 'zettelkasten':
      return '<div class="zettels">' + b.cards.map((c) => '<div class="box" id="' + esc('z-' + c.id) + '"><div class="box-label" dir="auto">' + esc(c.title) + '</div><p dir="auto">' + esc(c.text) + cites(i, c.cites) + '</p>' +
        (c.links.length ? '<p class="muted">' + esc(t('zettel.links')) + c.links.map((l) => { const o = b.cards.find((x) => x.id === l); return o ? '<a href="#' + esc('z-' + o.id) + '">' + esc(o.title) + '</a>' : '' }).filter(Boolean).join(', ') + '</p>' : '') +
        '</div>').join('') + '</div>'
  }
}

export function mindmapSvg(b: Extract<FrameworkBody, { kind: 'mindmap' }>): string {
  const L = layoutMindmap(b)
  const edges = L.edges.map((e) => {
    const mx = (e.x1 + e.x2) / 2, my = (e.y1 + e.y2) / 2
    return '<path d="M' + e.x1 + ' ' + e.y1 + ' Q' + mx + ' ' + e.y1 + ' ' + e.x2 + ' ' + e.y2 + '" fill="none" stroke="var(--sn-' + (e.level === 1 ? 'accent' : 'line-strong') + ')" stroke-width="' + (e.level === 1 ? 2 : 1.5) + '"/>'
  }).join('')
  const nodes = L.nodes.map((n) => {
    const fill = n.level === 0 ? 'var(--sn-accent)' : n.level === 1 ? 'var(--sn-accent-soft)' : 'var(--sn-surface)'
    const ink = n.level === 0 ? 'var(--sn-on-accent)' : 'var(--sn-ink)'
    const stroke = n.level === 2 ? ' stroke="var(--sn-line-strong)"' : ''
    const y0 = n.y - ((n.lines.length - 1) * 18) / 2
    return '<g><title>' + esc(n.full) + '</title><rect x="' + (n.x - n.w / 2) + '" y="' + (n.y - n.h / 2) + '" width="' + n.w + '" height="' + n.h + '" rx="' + (n.level === 0 ? 14 : 10) + '" fill="' + fill + '"' + stroke + '/>' +
      n.lines.map((l, k) => '<text x="' + n.x + '" y="' + (y0 + k * 18) + '" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="' + (n.level < 2 ? 600 : 400) + '" fill="' + ink + '">' + esc(l) + '</text>').join('') + '</g>'
  }).join('')
  return '<div class="mindmap"><svg viewBox="0 0 ' + L.width + ' ' + L.height + '" role="img" aria-label="' + esc(b.center) + '">' + edges + nodes + '</svg></div>'
}

function visualHtml(i: ExportInput, v: Visual, idx: number): string {
  const title = '<div class="visual-title" dir="auto">' + esc(v.title) + '</div>'
  if (v.kind === 'chart') {
    const png = i.charts[idx]
    const body = png && /^data:image\/png;base64,/.test(png) ? '<img class="chart" alt="' + esc(v.title) + '" src="' + png + '">'
      : '<div class="table-wrap"><table><thead><tr><th>' + esc(i.t('chart.label')) + '</th>' + v.datasets.map((d) => '<th>' + esc(d.label) + '</th>').join('') + '</tr></thead><tbody>' +
        v.labels.map((l, k) => '<tr><th dir="auto">' + esc(l) + '</th>' + v.datasets.map((d) => '<td>' + esc(String(d.data[k] ?? '')) + (v.unit ? ' ' + esc(v.unit) : '') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
    return '<figure class="visual">' + title + body + '<figcaption>' + cites(i, v.cites) + '</figcaption></figure>'
  }
  const svg = v.svg && /^\s*<svg[\s>]/i.test(v.svg) ? inertSvg(v.svg) : ''
  const fb = v.fallback.kind === 'list' ? '<ul>' + v.fallback.items.map((x) => '<li dir="auto">' + esc(x) + '</li>').join('') + '</ul>'
    : '<div class="table-wrap"><table><thead><tr>' + v.fallback.columns.map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
      v.fallback.rows.map((r) => '<tr>' + r.map((c) => '<td dir="auto">' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
  return '<figure class="visual">' + title + (svg ? '<div class="diagram" role="img" aria-label="' + esc(v.alt) + '">' + svg + '</div>' : fb) + '<figcaption>' + cites(i, v.cites) + '</figcaption></figure>'
}

function bodyHtml(i: ExportInput): string {
  const n = i.note
  if (n.checklist) return '<ul class="check">' + n.checklist.map((c) => '<li class="' + (c.done ? 'done' : '') + '">' + (c.done ? '&#9745; ' : '&#9744; ') + '<span dir="auto">' + esc(c.text) + '</span></li>').join('') + '</ul>'
  if (!n.body.trim()) return ''
  return '<div class="usertext" dir="auto">' + parseBody(n.body).map((p) => p.kind === 'text' ? esc(p.text) : p.kind === 'link' ? '<strong>' + esc(p.title) + '</strong>'
    : '<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">' + esc(p.url) + '</a>').join('') + '</div>'
}

function contentHtml(i: ExportInput): string {
  const parts: string[] = []
  for (const c of i.content) {
    const s = i.note.sources.find((x) => x.id === c.sourceId)
    if (!c.extract || !s) continue
    const e = c.extract
    let h = '<div class="extract"><div class="extract-title" dir="auto">' + esc(s.title || s.file?.name || s.url || '') + '</div>'
    if (e.segments && e.segments.length) {
      h += '<div class="muted">' + esc(i.t(('origin.' + (s.transcriptOrigin ?? 'missing')) as Key)) + '</div><div class="transcript">' +
        e.segments.map((g) => '<p><span class="ts">' + esc(formatTimestamp(g.startMs)) + '</span> <span dir="auto">' + esc(g.text) + '</span></p>').join('') + '</div>'
    } else if (e.pages && e.pages.length) {
      h += e.pages.map((p) => '<div class="page"><div class="muted">' + esc(p.noText ? i.t('detail.pageNoText', { n: p.page }) : i.t('detail.page', { n: p.page })) + '</div>' + (p.noText ? '' : '<p dir="auto">' + esc(p.text) + '</p>') + '</div>').join('')
    } else if (e.text) h += '<div class="plain" dir="auto">' + esc(e.text) + '</div>'
    if (e.truncated) h += '<p class="muted">' + esc(i.t('detail.truncated')) + '</p>'
    parts.push(h + '</div>')
  }
  return parts.join('')
}

const CSS_VARS = ['--sn-ground', '--sn-surface', '--sn-surface-2', '--sn-ink', '--sn-ink-2', '--sn-ink-3', '--sn-accent', '--sn-accent-soft', '--sn-accent-ink', '--sn-on-accent', '--sn-line', '--sn-line-strong', '--sn-font']

export function buildExportHtml(i: ExportInput): string {
  const t = i.t
  const n = i.note
  const s = n.summary
  const vars = CSS_VARS.map((k) => (i.tokens[k] ? k + ':' + token(i.tokens[k]) + ';' : '')).join('')
  const title = n.title.trim() || t('card.untitled')
  const section = (h: string, inner: string) => (inner ? '<section><h2>' + esc(h) + '</h2>' + inner + '</section>' : '')
  const sources = n.sources.map((x, k) => {
    const href = safeHref(x.url)
    const label = esc(x.title || x.file?.name || x.url || '')
    const thumb = x.thumbnail && i.images[x.thumbnail] ? '<img class="thumb" alt="" src="' + i.images[x.thumbnail] + '">' : ''
    return '<li>' + thumb + '<span>' + (n.sources.length > 1 ? (k + 1) + '. ' : '') + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>' : label) +
      ' <span class="muted">' + esc(t(('kind.' + x.kind) as Key)) + (x.lang ? ' · ' + esc(x.lang) : '') + '</span></span></li>'
  }).join('')
  const media = n.sources.flatMap((x) => x.media).map((m) => {
    const ref = m.sha ? 'file?sha=' + m.sha : m.posterSha ? 'file?sha=' + m.posterSha : null
    const data = ref ? i.images[ref] : undefined
    return data ? '<figure class="media"><img alt="' + esc(m.description ?? '') + '" src="' + data + '">' + (m.description ? '<figcaption dir="auto">' + esc(m.description) + '</figcaption>' : '') + '</figure>' : ''
  }).join('')
  const objective = s?.objective ? (s.objective.relevant ? '<ul>' + s.objective.points.map((p) => '<li dir="auto">' + esc(p.text) + cites(i, p.cites) + '</li>').join('') + '</ul>'
    : '<p dir="auto">' + esc(s.objective.note || t('detail.objectiveNone')) + '</p>') : ''
  const related = i.relations.filter((r) => r.origin !== 'backlink').map((r) => '<li><strong dir="auto">' + esc(r.otherTitle) + '</strong>' + (r.reason ? ' <span class="muted" dir="auto">' + esc(r.reason) + '</span>' : '') + '</li>').join('')
  const backlinks = i.relations.filter((r) => r.origin === 'backlink').map((r) => '<li dir="auto">' + esc(r.otherTitle) + '</li>').join('')
  const tips = i.tips.map((x) => '<div class="box"><div class="box-label" dir="auto">' + esc(x.projectName) + '</div><p dir="auto"><strong>' + esc(t('tips.why')) + ':</strong> ' + esc(x.why) + '</p><p dir="auto"><strong>' + esc(t('tips.how')) + ':</strong> ' + esc(x.how) + '</p></div>').join('')
  const fw = s ? esc(t(('fw.' + s.framework) as Key)) + (s.chosenByAuto ? ' · ' + esc(t('fw.chosen', { name: t(('fw.' + s.framework) as Key) })) : '') : ''
  const css = ':root{' + vars + '}' +
    '*{box-sizing:border-box}body{margin:0;background:var(--sn-ground);color:var(--sn-ink);font:15px/1.55 var(--sn-font,system-ui,sans-serif)}' +
    'main{max-width:880px;margin:0 auto;padding:40px 24px 64px}h1{font-size:30px;line-height:1.2;margin:0 0 8px}h2{font-size:18px;margin:0 0 12px}' +
    'section{background:var(--sn-surface);border-radius:16px;padding:20px 24px;margin:16px 0}.muted,figcaption{color:var(--sn-ink-2);font-size:13px}' +
    'a{color:var(--sn-accent-ink)}ul,ol{padding-inline-start:22px;margin:6px 0}li{margin:4px 0}.cite{display:inline-block;font-size:12px;padding:1px 8px;margin:0 4px 0 0;border-radius:999px;background:var(--sn-accent-soft);color:var(--sn-accent-ink)}' +
    '.exec{background:var(--sn-accent-soft)}.cornell-head,.cornell-row{display:grid;grid-template-columns:30% 1fr;gap:16px;padding:10px 0;border-bottom:1px solid var(--sn-line)}' +
    '.cornell-head{font-weight:600;font-size:13px;color:var(--sn-ink-2)}.cue{font-weight:600}.cornell-sum{margin-top:12px;padding:12px 16px;border-radius:12px;background:var(--sn-surface-2)}' +
    '.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:start;padding:8px 10px;border-bottom:1px solid var(--sn-line);vertical-align:top}' +
    '.boxes,.zettels{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}.box{border-radius:12px;padding:12px 14px;background:var(--sn-surface-2)}.box-label{font-weight:700;margin-bottom:4px}' +
    '.mindmap svg,.diagram svg{width:100%;height:auto;max-height:640px}.diagram{color:var(--sn-ink)}.visual{margin:16px 0}.visual-title{font-weight:600;margin-bottom:8px}img.chart{width:100%;height:auto}' +
    '.sources{list-style:none;padding:0}.sources li{display:flex;gap:12px;align-items:center}.thumb{width:96px;height:54px;object-fit:cover;border-radius:8px}' +
    '.media{display:inline-block;margin:0 8px 8px 0;max-width:260px}.media img{max-width:100%;border-radius:12px}.usertext,.plain{white-space:pre-wrap}.ts{font-variant-numeric:tabular-nums;color:var(--sn-accent-ink);font-weight:600}' +
    '.transcript p{margin:4px 0}.extract{margin:12px 0}.extract-title{font-weight:600}.check{list-style:none;padding:0}.check .done span{text-decoration:line-through;color:var(--sn-ink-2)}' +
    'footer{color:var(--sn-ink-3);font-size:12px;text-align:center}'
  return '<!doctype html>\n<html lang="' + esc(s?.lang || n.summaryLang || 'en') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
    '<title>' + esc(title) + '</title><style>' + css + '</style></head><body><main>' +
    '<header><h1 dir="auto">' + esc(title) + '</h1><div class="muted">' + esc(t('detail.created', { date: fmtDate(n.createdAt, i.intl) })) + ' · ' + esc(t('detail.updated', { date: fmtDate(n.updatedAt, i.intl) })) +
    (n.labels.length ? ' · ' + n.labels.map(esc).join(', ') : '') + '</div>' + (sources ? '<ul class="sources">' + sources + '</ul>' : '') + '</header>' +
    (media ? '<section>' + media + '</section>' : '') +
    (s ? '<section class="exec"><h2>' + esc(t('detail.executive')) + '</h2><p dir="auto">' + esc(s.executive) + '</p></section>' : '') +
    section(t('detail.objective'), objective) +
    (s ? '<section><h2>' + esc(t('detail.summary')) + ' <span class="muted">' + fw + '</span></h2>' + frameworkHtml(i, s.body) + s.visuals.map((v, k) => visualHtml(i, v, k)).join('') + '</section>' : '') +
    section(t('detail.related'), related ? '<ul>' + related + '</ul>' : '') +
    section(t('detail.backlinks'), backlinks ? '<ul>' + backlinks + '</ul>' : '') +
    section(t('detail.yourText'), bodyHtml(i)) +
    section(t('detail.content'), contentHtml(i)) +
    section(t('detail.tips'), tips ? '<div class="boxes">' + tips + '</div>' : '') +
    '<footer>' + esc(t('export.generated', { date: fmtDate(i.generatedAt, i.intl) })) + '</footer></main></body></html>\n'
}

function fmtDate(iso: string, intl: string): string {
  const d = Date.parse(iso)
  if (!Number.isFinite(d)) return ''
  try { return new Intl.DateTimeFormat(intl, { year: 'numeric', month: 'short', day: 'numeric' }).format(d) } catch { return iso.slice(0, 10) }
}

export function exportFileName(title: string): string {
  const base = title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'note'
  return base + '.html'
}
