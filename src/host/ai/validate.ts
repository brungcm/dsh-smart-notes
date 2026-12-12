/**
 * Maps the model JSON onto the Summary type and checks it (plan §6.5): framework shape, executive <= 80 words,
 * Summary word range, citations on every key point, objective section, charts verified against the cited extract
 * text, visual limits, sanitized SVG with a list/table fallback, keywords and entities.
 * Returns the normalized candidate plus the problems that a repair attempt should fix.
 */
import type {
  Cite, Cited, ConcreteFramework, Framework, FrameworkBody, Length, OutlineItem, Summary, Visual, ChartType,
} from '../../shared/types.ts'
import { EXECUTIVE_MAX_WORDS, LENGTH_RULES } from '../../shared/types.ts'
import type { Log } from '../contracts.ts'
import { countWords, isMostlyUnspaced } from '../../shared/words.ts'
import { summaryBodyText } from '../../shared/summary-text.ts'
import { arr, str } from './json.ts'
import type { ContentModel } from './content.ts'
import { textOf } from './content.ts'
import { numbersIn, valueInText } from './numbers.ts'
import { sanitizeSvg } from './svg.ts'
import { CONCRETE } from './prompts.ts'

export type Draft = Omit<Summary, 'model' | 'usage' | 'createdAt'>
export interface Candidate { draft: Draft | null; problems: string[]; score: number; fatal: boolean }

export interface ValidateContext {
  framework: Framework
  length: Length
  lang: string
  objective: string
  content: ContentModel
  log: Log
  /** effective minimum words of the Summary section (see summarize.ts: content shorter than the range) */
  minWords: number
}

const CHART_TYPES: ChartType[] = ['bar', 'horizontalBar', 'line', 'pie', 'doughnut', 'radar', 'scatter']

class Cites {
  missing = 0
  c: ContentModel
  defaultCite: Cite | null
  constructor(c: ContentModel, defaultCite: Cite | null) { this.c = c; this.defaultCite = defaultCite }
  map(v: unknown): Cite[] {
    const ids = new Set<string>()
    const raw = Array.isArray(v) ? v : typeof v === 'string' ? [v] : []
    for (const x of raw.slice(0, 20)) for (const m of String(x).matchAll(/c\d{1,5}/g)) ids.add(m[0])
    const out: Cite[] = []
    const seen = new Set<string>()
    for (const id of ids) {
      const u = this.c.anchors.get(id); if (!u) continue
      const key = JSON.stringify(u.cite)
      if (seen.has(key)) continue
      seen.add(key); out.push(u.cite)
      if (out.length >= 6) break
    }
    return out
  }
  anchors(v: unknown): string[] {
    const raw = Array.isArray(v) ? v : typeof v === 'string' ? [v] : []
    const out: string[] = []
    for (const x of raw.slice(0, 40)) for (const m of String(x).matchAll(/c\d{1,5}/g)) if (this.c.anchors.has(m[0]) && !out.includes(m[0])) out.push(m[0])
    return out
  }
  /** cites of one key point; counts it as missing when none is valid */
  point(v: unknown): Cite[] {
    const cs = this.map(v)
    if (cs.length) return cs
    if (this.defaultCite) return [this.defaultCite]
    this.missing++
    return []
  }
}

function cited(v: unknown, cites: Cites): Cited | null {
  if (typeof v === 'string') { const t = str(v); return t ? { text: t, cites: cites.point(null) } : null }
  const o = v as any
  const text = str(o?.text)
  return text ? { text, cites: cites.point(o?.cites) } : null
}

function outline(v: unknown, cites: Cites, depth: number): OutlineItem[] {
  const out: OutlineItem[] = []
  for (const x of arr(v, 60)) {
    const o = x as any
    const text = str(typeof x === 'string' ? x : o?.text)
    if (!text) continue
    out.push({ text, cites: cites.point(o?.cites), children: depth < 4 ? outline(o?.children, cites, depth + 1) : [] })
  }
  return out
}

/** Normalize a model body; null when it has no usable content. */
export function normalizeBody(kind: ConcreteFramework, b: any, cites: Cites): FrameworkBody | null {
  switch (kind) {
    case 'cornell': {
      const rows = arr(b?.rows, 40).map((r: any) => ({ cue: str(r?.cue, 300), notes: arr(r?.notes, 20).map((n) => cited(n, cites)).filter((n): n is Cited => !!n) }))
        .filter((r) => r.cue && r.notes.length)
      const summary = str(b?.summary)
      return rows.length ? { kind, rows, summary } : null
    }
    case 'outline': { const items = outline(b?.items, cites, 0); return items.length ? { kind, items } : null }
    case 'mindmap': {
      const center = str(b?.center, 300)
      const branches = arr(b?.branches, 12).map((x: any) => {
        const label = str(typeof x === 'string' ? x : x?.label, 400)
        return label ? {
          label, cites: cites.point(x?.cites),
          children: arr(x?.children, 12).map((c: any) => {
            const l = str(typeof c === 'string' ? c : c?.label, 400)
            return l ? { label: l, cites: cites.point(c?.cites) } : null
          }).filter((c): c is { label: string; cites: Cite[] } => !!c),
        } : null
      }).filter((x): x is NonNullable<typeof x> => !!x)
      return center && branches.length ? { kind, center, branches } : null
    }
    case 'charting': {
      let columns = arr(b?.columns, 12).map((c) => str(c, 200))
      const rawRows = arr(b?.rows, 60).map((r: any) => ({ label: str(r?.label, 300), cells: arr(r?.cells, 12).map((c) => str(c, 600)), cites: r?.cites }))
        .filter((r) => r.label)
      if (!rawRows.length) return null
      const width = Math.max(...rawRows.map((r) => r.cells.length), columns.length - 1, 1)
      // convention: columns[0] is the header of the row-label column, so columns.length === cells.length + 1
      if (columns.length === width) columns = ['', ...columns]
      while (columns.length < width + 1) columns.push('')
      columns = columns.slice(0, width + 1)
      const rows = rawRows.map((r) => {
        const cells = r.cells.slice(0, width)
        while (cells.length < width) cells.push('')
        return { label: r.label, cells, cites: cites.point(r.cites) }
      })
      return { kind, columns, rows }
    }
    case 'sentence': {
      const lines = arr(b?.lines, 120).map((l) => cited(l, cites)).filter((l): l is Cited => !!l)
      return lines.length ? { kind, lines } : null
    }
    case 'boxing': {
      const boxes = arr(b?.boxes, 20).map((x: any) => ({ label: str(x?.label, 300), points: arr(x?.points, 20).map((p) => cited(p, cites)).filter((p): p is Cited => !!p) }))
        .filter((x) => x.label && x.points.length)
      return boxes.length ? { kind, boxes } : null
    }
    case 'zettelkasten': {
      const raw = arr(b?.cards, 40).map((c: any, i) => ({ id: str(c?.id, 40) || 'z' + (i + 1), title: str(c?.title, 300), text: str(c?.text), cites: c?.cites, links: arr(c?.links, 20).map((l) => str(l, 40)) }))
        .filter((c) => c.title && c.text)
      if (!raw.length) return null
      const seen = new Set<string>()
      const idMap = new Map<string, string>()
      raw.forEach((c, i) => { const id = seen.has(c.id) ? 'z' + (i + 1) + '_' + i : c.id; seen.add(id); idMap.set(c.id, idMap.get(c.id) ?? id); c.id = id })
      const ids = new Set(raw.map((c) => c.id))
      const cards = raw.map((c) => ({ id: c.id, title: c.title, text: c.text, cites: cites.point(c.cites),
        links: [...new Set(c.links.map((l) => idMap.get(l) ?? l))].filter((l) => ids.has(l) && l !== c.id) }))
      return { kind, cards }
    }
  }
}

function plainFromSvg(svg: string): string[] {
  const out: string[] = []
  for (const m of svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)) {
    const t = m[1].replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
    if (t) out.push(t)
    if (out.length >= 30) break
  }
  return out
}

function visualsOf(raw: unknown, vc: ValidateContext, cites: Cites, notes: string[]): Visual[] {
  const max = LENGTH_RULES[vc.length].maxVisuals
  const out: Visual[] = []
  for (const v of arr(raw, 12) as any[]) {
    if (out.length >= max) { notes.push('visual dropped: over the limit of ' + max); continue }
    if (v?.kind === 'chart') {
      const title = str(v.title, 200)
      const labels = arr(v.labels, 24).map((l) => str(l, 120)).filter(Boolean)
      const chartType = CHART_TYPES.includes(v.chartType) ? v.chartType as ChartType : 'bar'
      const datasets = arr(v.datasets, 6).map((d: any) => ({
        label: str(d?.label, 120),
        data: arr(d?.data, 24).map((x) => (typeof x === 'number' ? x : typeof x === 'string' ? Number(x.replace(/[\s,%]/g, '')) : NaN)),
      })).filter((d) => d.data.length === labels.length && d.data.every((x) => Number.isFinite(x)))
      if (labels.length < 3 || !datasets.length) { notes.push('chart dropped: fewer than 3 valid values'); continue }
      const anchors = cites.anchors(v.cites)
      if (!anchors.length) { notes.push('chart dropped: no citation'); continue }
      // REQ-07.2: every value must be found in the text the chart cites
      const nums = numbersIn(textOf(vc.content, anchors))
      const missing = datasets.flatMap((d) => d.data).filter((x) => !valueInText(x, nums))
      if (missing.length) { notes.push('chart dropped: values not found in cited text: ' + missing.slice(0, 5).join(', ')); continue }
      out.push({ kind: 'chart', title, chartType, labels, datasets, unit: str(v.unit, 40) || null, cites: cites.map(anchors) })
    } else if (v?.kind === 'diagram') {
      const title = str(v.title, 200)
      const svg = sanitizeSvg(typeof v.svg === 'string' ? v.svg : '')
      let fallback: Extract<Visual, { kind: 'diagram' }>['fallback'] | null = null
      const fb = v.fallback
      if (fb?.kind === 'table') {
        const columns = arr(fb.columns, 12).map((c) => str(c, 200))
        const rows = arr(fb.rows, 60).map((r) => arr(r, 12).map((c) => str(c, 400))).filter((r) => r.some(Boolean))
          .map((r) => { const x = r.slice(0, Math.max(columns.length, 1)); while (x.length < columns.length) x.push(''); return x })
        if (columns.length && rows.length) fallback = { kind: 'table', columns, rows }
      }
      if (!fallback) {
        const items = arr(fb?.kind === 'list' ? fb.items : Array.isArray(fb) ? fb : [], 60).map((x) => str(x, 400)).filter(Boolean)
        const fromSvg = items.length ? items : svg ? plainFromSvg(svg) : []
        if (fromSvg.length) fallback = { kind: 'list', items: fromSvg }
      }
      if (!fallback) { notes.push('diagram dropped: no data for a fallback'); continue }
      if (!svg) notes.push('diagram svg rejected by the sanitizer; fallback kept')
      const alt = str(v.alt, 400) || title || (fallback.kind === 'list' ? fallback.items.slice(0, 5).join('; ') : fallback.columns.join(', '))
      out.push({ kind: 'diagram', title, diagramType: str(v.diagramType, 40) || 'diagram', svg: svg ?? '', alt, fallback, cites: cites.map(v.cites) })
    }
  }
  return out
}

function stringsOf(v: unknown, max: number, len: number): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const x of arr(v, 60)) {
    const s = str(x, len); const k = s.toLowerCase()
    if (s && !seen.has(k)) { seen.add(k); out.push(s) }
    if (out.length >= max) break
  }
  return out
}

/** Local keyword fallback: frequent longer words of the summary. */
function localKeywords(text: string): string[] {
  const freq = new Map<string, number>()
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (w.length >= 5) freq.set(w, (freq.get(w) ?? 0) + 1)
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w)
}

/** Trim to at most max words (sentence boundary when possible); used only on the final accepted candidate. */
export function trimToWords(text: string, max: number): string {
  if (countWords(text) <= max) return text
  const sentences = text.split(/(?<=[.!?。！？])\s*/u)
  let out = ''
  for (const s of sentences) {
    const next = out ? out + (isMostlyUnspaced(s) ? '' : ' ') + s : s
    if (countWords(next) > max) break
    out = next
  }
  if (out && countWords(out) >= max * 0.5) return out
  if (isMostlyUnspaced(text)) return Array.from(text).slice(0, Math.floor(max * 1.5) - 1).join('') + '…'
  return text.split(/\s+/).slice(0, max - 1).join(' ') + '…'
}

export function evaluate(raw: unknown, vc: ValidateContext): Candidate {
  if (!raw || typeof raw !== 'object') return { draft: null, problems: ['Reply with exactly one valid JSON object following the JSON CONTRACT.'], score: 1e9, fatal: true }
  const o = raw as any
  const problems: string[] = []
  let score = 0
  const bodyOnly = vc.content.units.length > 0 && vc.content.units.every((u) => u.cite.loc.kind === 'body')
  const cites = new Cites(vc.content, bodyOnly ? { sourceId: null, loc: { kind: 'body' } } : null)

  // framework (REQ-09.3..09.10)
  let fw: ConcreteFramework | null = null
  let chosenByAuto = false
  const bodyKind = CONCRETE.includes(o.body?.kind) ? o.body.kind as ConcreteFramework : null
  if (vc.framework === 'auto') {
    chosenByAuto = true
    fw = CONCRETE.includes(o.framework) ? o.framework : bodyKind
    if (fw && bodyKind && bodyKind !== fw) fw = bodyKind
  } else {
    fw = vc.framework
    if (bodyKind && bodyKind !== fw) { problems.push('The body must use the "' + fw + '" framework (body.kind "' + fw + '"), not "' + bodyKind + '".'); score += 500 }
  }
  const body = fw ? normalizeBody(fw, o.body, cites) : null
  if (!fw || !body) {
    return { draft: null, problems: [...problems, '"body" is missing or empty: lay out the Summary section as ' + (fw ? 'the "' + fw + '" body shape' : 'one of the framework body shapes') + '.'], score: 1e8, fatal: true }
  }

  // executive (REQ-06.2)
  const executive = str(o.executive, 3000)
  if (!executive) { problems.push('"executive" is empty: write the Executive summary.'); score += 1e6 }
  const ew = countWords(executive)
  if (ew > EXECUTIVE_MAX_WORDS) { problems.push('"executive" has ' + ew + ' words; it must have at most ' + EXECUTIVE_MAX_WORDS + ' words. Shorten it.'); score += (ew - EXECUTIVE_MAX_WORDS) * 3 }

  // Summary word range (REQ-06.4)
  const r = LENGTH_RULES[vc.length]
  const bw = countWords(summaryBodyText(body))
  if (bw > r.maxWords) { problems.push('The body has ' + bw + ' words; it must have between ' + vc.minWords + ' and ' + r.maxWords + '. Shorten it to about ' + Math.round((vc.minWords + r.maxWords) / 2) + ' words.'); score += bw - r.maxWords }
  else if (bw < vc.minWords) { problems.push('The body has ' + bw + ' words; it must have between ' + vc.minWords + ' and ' + r.maxWords + '. Expand it to about ' + Math.round((vc.minWords + r.maxWords) / 2) + ' words with more points, explanation and context from the content (no invented facts).'); score += vc.minWords - bw }

  // objective (REQ-06.5, 06.6)
  let objective: Draft['objective'] = null
  if (vc.objective.trim()) {
    const ob = o.objective
    if (!ob || typeof ob !== 'object') { problems.push('"objective" is missing: fill the For-your-objective section (or set relevant false with a note when nothing serves the objective).'); score += 200 }
    const points = arr(ob?.points, 20).map((p) => cited(p, cites)).filter((p): p is Cited => !!p)
    const note = str(ob?.note, 1000)
    const relevant = points.length > 0 && ob?.relevant !== false
    if (!relevant && !note && ob) { problems.push('"objective.note" must say that the content does not serve the objective.'); score += 100 }
    objective = { relevant, points: relevant ? points : [], note }
  }

  // citations (REQ-06.7)
  if (cites.missing) { problems.push(cites.missing + ' key points have no valid "cites"; add the anchors (like "c12") that support each one.'); score += cites.missing * 5 }

  const notes: string[] = []
  const visuals = visualsOf(o.visuals, vc, cites, notes)
  if (notes.length) vc.log.info('summary visuals adjusted', notes)

  let keywords = stringsOf(o.keywords, 12, 60)
  const entities = stringsOf(o.entities, 15, 80)
  if (!keywords.length) keywords = localKeywords(executive + '\n' + summaryBodyText(body))

  const draft: Draft = { version: 1, lang: vc.lang, length: vc.length, framework: fw, chosenByAuto, executive, body, objective, visuals, keywords, entities }
  return { draft, problems, score, fatal: !executive }
}

/** Final touches on the accepted candidate so the returned Summary never breaks REQ-06.2 / 06.6. */
export function finalize(d: Draft, objectiveText: string, log: Log): Draft {
  let executive = d.executive
  if (countWords(executive) > EXECUTIVE_MAX_WORDS) {
    log.warn('executive summary trimmed to ' + EXECUTIVE_MAX_WORDS + ' words', { words: countWords(executive) })
    executive = trimToWords(executive, EXECUTIVE_MAX_WORDS)
  }
  let objective = d.objective
  if (objectiveText.trim() && !objective) objective = { relevant: false, points: [], note: '' }
  return { ...d, executive, objective }
}
