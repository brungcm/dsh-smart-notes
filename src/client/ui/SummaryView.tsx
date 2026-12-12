/** Summary rendering: executive summary, objective, the framework body (REQ-09.3–09.9), citations (REQ-06.7) and visuals (REQ-07). Read-only (REQ-06.9). */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Chart, registerables, type ChartConfiguration } from 'chart.js'
import type { Cite, FrameworkBody, OutlineItem, Source, Summary, Visual } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { layoutMindmap } from '../logic/mindmap.ts'
import { formatTimestamp } from '../logic/time.ts'
import { useSn } from './context.tsx'
import { Clock3, Ico } from './icons.tsx'
import { cx } from './kit.tsx'

Chart.register(...registerables)

/** Detail-level services used by citations: seeking the player, scrolling to media, the chart registry for export. */
export interface DetailBus {
  sources: Source[]
  canSeek(sourceId: string | null): boolean
  seek(sourceId: string | null, ms: number): void
  showMedia(sourceId: string | null, index: number): void
  charts: Map<number, Chart>
}
export const BusContext = createContext<DetailBus | null>(null)

export function CiteChips({ cites }: { cites: Cite[] }) {
  const bus = useContext(BusContext)
  const { t } = useSn()
  if (!cites.length) return null
  const srcs = bus?.sources ?? []
  return (
    <span className="sn-cites">
      {cites.slice(0, 6).map((c, k) => {
        const n = c.sourceId ? srcs.findIndex((s) => s.id === c.sourceId) : -1
        const src = n >= 0 ? srcs[n] : null
        const prefix = srcs.length > 1 && n >= 0 ? (n + 1) + ' · ' : ''
        const srcTitle = src ? (src.title || src.file?.name || src.url || '') : ''
        const l = c.loc
        if (l.kind === 'time') {
          const time = formatTimestamp(l.ms)
          if (bus?.canSeek(c.sourceId)) {
            return <button key={k} type="button" className="sn-cite sn-cite--btn" title={srcTitle} aria-label={t('detail.seek', { time }) + (srcTitle ? ' · ' + srcTitle : '')}
              onClick={() => bus.seek(c.sourceId, l.ms)}><Ico icon={Clock3} size={14} />{prefix}{time}</button>
          }
          return <span key={k} className="sn-cite" title={srcTitle}>{prefix}{t('cite.time', { time })}</span>
        }
        if (l.kind === 'media') {
          return <button key={k} type="button" className="sn-cite sn-cite--btn" title={srcTitle} onClick={() => bus?.showMedia(c.sourceId, l.index)}>{prefix}{t('cite.media', { n: l.index + 1 })}</button>
        }
        const text = l.kind === 'page' ? t('cite.page', { n: l.page }) : l.kind === 'section' ? l.label : t('cite.body')
        return <span key={k} className="sn-cite" title={l.kind === 'page' ? t('cite.pageLong', { n: l.page }) + (srcTitle ? ' · ' + srcTitle : '') : srcTitle || undefined} dir="auto">{prefix}{text}</span>
      })}
    </span>
  )
}

export function SummaryBlocks({ summary }: { summary: Summary }) {
  const { t } = useSn()
  const fwName = t(('fw.' + summary.framework) as Key)
  return (
    <>
      <section className="sn-sec sn-sec--exec" aria-labelledby="sn-exec">
        <h2 className="sn-h2" id="sn-exec">{t('detail.executive')}</h2>
        <p className="sn-exec" dir="auto">{summary.executive}</p>
      </section>
      {summary.objective && (
        <section className="sn-sec" aria-labelledby="sn-obj">
          <h2 className="sn-h2" id="sn-obj">{t('detail.objective')}</h2>
          {summary.objective.relevant && summary.objective.points.length ? (
            <ul className="sn-list">{summary.objective.points.map((p, i) => <li key={i}><span dir="auto">{p.text}</span><CiteChips cites={p.cites} /></li>)}</ul>
          ) : <p className="sn-muted" dir="auto">{summary.objective.note || t('detail.objectiveNone')}</p>}
        </section>
      )}
      <section className="sn-sec" aria-labelledby="sn-sum">
        <div className="sn-sec__head">
          <h2 className="sn-h2" id="sn-sum">{t('detail.summary')}</h2>
          <span className="sn-pill">{summary.chosenByAuto ? t('fw.chosen', { name: fwName }) : fwName}</span>
        </div>
        <FrameworkView body={summary.body} />
        {summary.visuals.length > 0 && (
          <div className="sn-visuals">{summary.visuals.map((v, i) => <VisualView key={i} v={v} index={i} />)}</div>
        )}
      </section>
    </>
  )
}

export function FrameworkView({ body }: { body: FrameworkBody }) {
  const { t } = useSn()
  switch (body.kind) {
    case 'cornell':
      return (
        <div className="sn-cornell">
          <div className="sn-cornell__head" aria-hidden><span>{t('cornell.cues')}</span><span>{t('cornell.notes')}</span></div>
          {body.rows.map((r, i) => (
            <div key={i} className="sn-cornell__row">
              <div className="sn-cornell__cue" dir="auto"><span className="sn-sr">{t('cornell.cues')}: </span>{r.cue}</div>
              <ul className="sn-list">{r.notes.map((n, k) => <li key={k}><span dir="auto">{n.text}</span><CiteChips cites={n.cites} /></li>)}</ul>
            </div>
          ))}
          <div className="sn-cornell__sum"><div className="sn-label-strong">{t('cornell.summary')}</div><p dir="auto">{body.summary}</p></div>
        </div>
      )
    case 'outline': return <div className="sn-outline"><OutlineList items={body.items} depth={0} /></div>
    case 'mindmap': return <MindMap body={body} />
    case 'charting':
      return (
        <div className="sn-tablewrap" tabIndex={0} role="region" aria-label={t('fw.charting')}>
          <table className="sn-table">
            <thead><tr>{body.columns.map((c, i) => <th key={i} scope="col" dir="auto">{c}</th>)}</tr></thead>
            <tbody>{body.rows.map((r, i) => (
              <tr key={i}><th scope="row" dir="auto">{r.label}<CiteChips cites={r.cites} /></th>{r.cells.map((c, k) => <td key={k} dir="auto">{c}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )
    case 'sentence':
      return <ol className="sn-sentences">{body.lines.map((l, i) => <li key={i}><span dir="auto">{l.text}</span><CiteChips cites={l.cites} /></li>)}</ol>
    case 'boxing':
      return (
        <div className="sn-boxes">
          {body.boxes.map((b, i) => (
            <div key={i} className="sn-box">
              <div className="sn-box__label" dir="auto">{b.label}</div>
              <ul className="sn-list">{b.points.map((p, k) => <li key={k}><span dir="auto">{p.text}</span><CiteChips cites={p.cites} /></li>)}</ul>
            </div>
          ))}
        </div>
      )
    case 'zettelkasten':
      return (
        <div className="sn-boxes sn-zettels">
          {body.cards.map((c) => (
            <div key={c.id} className="sn-box" id={'sn-z-' + c.id} tabIndex={-1}>
              <div className="sn-box__label" dir="auto">{c.title}</div>
              <p dir="auto">{c.text}</p>
              <CiteChips cites={c.cites} />
              {c.links.length > 0 && (
                <div className="sn-zlinks"><span className="sn-caption">{t('zettel.links')}</span>
                  {c.links.map((l) => { const o = body.cards.find((x) => x.id === l); return o ? (
                    <button key={l} type="button" className="sn-linkbtn" onClick={() => { const el = document.getElementById('sn-z-' + l); el?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }); el?.focus() }} dir="auto">{o.title}</button>
                  ) : null })}
                </div>
              )}
            </div>
          ))}
        </div>
      )
  }
}

function OutlineList({ items, depth }: { items: OutlineItem[]; depth: number }) {
  if (!items.length || depth > 6) return null
  return (
    <ul className={cx('sn-list', depth === 0 && 'sn-outline__top')}>
      {items.map((it, i) => <li key={i}><span dir="auto">{it.text}</span><CiteChips cites={it.cites} /><OutlineList items={it.children} depth={depth + 1} /></li>)}
    </ul>
  )
}

/** Radial mind map drawn from the JSON (REQ-09.5). */
export function MindMap({ body }: { body: Extract<FrameworkBody, { kind: 'mindmap' }> }) {
  const L = useMemo(() => layoutMindmap(body), [body])
  return (
    <div className="sn-mindmap">
      <svg viewBox={'0 0 ' + L.width + ' ' + L.height} role="img" aria-label={body.center} style={{ maxWidth: L.width }}>
        {L.edges.map((e, i) => (
          <path key={i} d={'M' + e.x1 + ' ' + e.y1 + ' Q' + (e.x1 + e.x2) / 2 + ' ' + e.y1 + ' ' + e.x2 + ' ' + e.y2} className={'sn-mm__edge sn-mm__edge--' + e.level} />
        ))}
        {L.nodes.map((n) => {
          const y0 = n.y - ((n.lines.length - 1) * 18) / 2
          return (
            <g key={n.id} className={'sn-mm__node sn-mm__node--' + n.level}>
              <title>{n.full}</title>
              <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx={n.level === 0 ? 14 : 10} />
              {n.lines.map((l, k) => <text key={k} x={n.x} y={y0 + k * 18} textAnchor="middle" dominantBaseline="central">{l}</text>)}
            </g>
          )
        })}
      </svg>
      <ul className="sn-sr">
        {body.branches.map((b, i) => <li key={i}>{b.label}{b.children.length ? <ul>{b.children.map((c, k) => <li key={k}>{c.label}</li>)}</ul> : null}</li>)}
      </ul>
    </div>
  )
}

export function reduceMotion(): boolean { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches }

/* ---------------- visuals ---------------- */

/** Resolves any CSS colour (including var() and color-mix()) to rgba() through a 1x1 canvas. */
export function resolveColor(el: Element, expr: string): string {
  const probe = document.createElement('span')
  probe.style.color = expr
  probe.style.display = 'none'
  el.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  try {
    const c = document.createElement('canvas'); c.width = c.height = 1
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return computed
    g.clearRect(0, 0, 1, 1); g.fillStyle = computed; g.fillRect(0, 0, 1, 1)
    const [r, gg, b, a] = g.getImageData(0, 0, 1, 1).data
    return 'rgba(' + r + ',' + gg + ',' + b + ',' + (a / 255).toFixed(3) + ')'
  } catch { return computed }
}

/** Theme revision: changes when DSH switches light/dark (REQ-07.6). */
export function useThemeRev(): number {
  const [rev, setRev] = useState(0)
  useEffect(() => {
    const mo = new MutationObserver(() => setRev((r) => r + 1))
    mo.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'class', 'style'] })
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
    const on = () => setRev((r) => r + 1)
    mq?.addEventListener('change', on)
    return () => { mo.disconnect(); mq?.removeEventListener('change', on) }
  }, [])
  return rev
}

function VisualView({ v, index }: { v: Visual; index: number }) {
  return (
    <figure className="sn-visual">
      <figcaption className="sn-visual__title" dir="auto">{v.title}</figcaption>
      {v.kind === 'chart' ? <ChartView v={v} index={index} /> : <DiagramView v={v} />}
      <CiteChips cites={v.cites} />
    </figure>
  )
}

const SHADES = [100, 62, 38, 22, 80, 50]

function ChartView({ v, index }: { v: Extract<Visual, { kind: 'chart' }>; index: number }) {
  const { t } = useSn()
  const bus = useContext(BusContext)
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const themeRev = useThemeRev()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || failed) return
    let chart: Chart | null = null
    try {
      if (!v.labels.length || !v.datasets.length || v.datasets.some((d) => d.data.some((x) => typeof x !== 'number' || !Number.isFinite(x)))) throw new Error('bad data')
      const host = canvas.parentElement as HTMLElement
      const col = (e: string) => resolveColor(host, e)
      const ink2 = col('var(--sn-ink-2)'), line = col('var(--sn-line)'), surface = col('var(--sn-surface)')
      const shade = (k: number) => col('color-mix(in srgb, var(--sn-accent) ' + SHADES[k % SHADES.length] + '%, var(--sn-surface))')
      const round = v.chartType === 'pie' || v.chartType === 'doughnut'
      const type = v.chartType === 'horizontalBar' ? 'bar' : v.chartType
      const datasets = v.datasets.map((d, k) => ({
        label: d.label,
        data: type === 'scatter' ? d.data.map((y, x) => ({ x, y })) : d.data,
        backgroundColor: round ? v.labels.map((_, j) => shade(j)) : type === 'line' || type === 'radar' ? shade(k + 3) : shade(k),
        borderColor: round ? surface : shade(k),
        borderWidth: round ? 2 : type === 'line' || type === 'radar' ? 2 : 0,
        borderRadius: type === 'bar' ? 6 : 0,
        pointRadius: 3,
        fill: type === 'radar',
      }))
      const reduce = reduceMotion()
      const cfg = {
        type,
        data: { labels: v.labels, datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: reduce ? false : { duration: 300 },
          indexAxis: v.chartType === 'horizontalBar' ? 'y' : 'x',
          color: ink2,
          font: { family: getComputedStyle(host).fontFamily, size: 12 },
          plugins: {
            legend: { display: v.datasets.length > 1 || round, labels: { color: ink2, boxWidth: 12, boxHeight: 12 } },
            tooltip: { callbacks: { label: (c: any) => (c.dataset.label ? c.dataset.label + ': ' : '') + (c.formattedValue ?? c.raw) + (v.unit ? ' ' + v.unit : '') } },
          },
          scales: round ? {} : type === 'radar' ? { r: { grid: { color: line }, angleLines: { color: line }, pointLabels: { color: ink2 }, ticks: { color: ink2, backdropColor: 'transparent' } } }
            : { x: { grid: { color: line }, ticks: { color: ink2 }, border: { display: false } }, y: { grid: { color: line }, ticks: { color: ink2 }, border: { display: false } } },
        },
      } as unknown as ChartConfiguration
      chart = new Chart(canvas, cfg)
      bus?.charts.set(index, chart)
    } catch { setFailed(true) }
    return () => { if (chart) { bus?.charts.delete(index); chart.destroy() } }
  }, [v, themeRev, failed, index, bus])
  const table = (
    <div className="sn-tablewrap">
      <table className="sn-table">
        <thead><tr><th scope="col">{t('chart.label')}</th>{v.datasets.map((d, i) => <th key={i} scope="col" dir="auto">{d.label || t('chart.series')}</th>)}</tr></thead>
        <tbody>{v.labels.map((l, i) => <tr key={i}><th scope="row" dir="auto">{l}</th>{v.datasets.map((d, k) => <td key={k}>{String(d.data[i] ?? '')}{v.unit ? ' ' + v.unit : ''}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
  if (failed) return <div className="sn-fallback"><p className="sn-caption">{t('chart.failed')}</p>{table}</div>
  return (
    <>
      <div className="sn-chart"><canvas ref={ref} role="img" aria-label={v.title} /></div>
      <details className="sn-chart__data"><summary className="sn-caption">{t('chart.label')} / {t('chart.series')}</summary>{table}</details>
    </>
  )
}

/** Defence in depth on top of the Host sanitizer: parse, drop scripts, handlers, foreignObject and non-fragment links. */
export function cleanSvg(markup: string): string | null {
  if (!markup || !/^\s*<svg[\s>]/i.test(markup)) return null
  try {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
    const root = doc.documentElement
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) return null
    for (const el of [...root.querySelectorAll('script, foreignObject, iframe, object, embed')]) el.remove()
    for (const el of [root, ...root.querySelectorAll('*')]) {
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase()
        if (n.startsWith('on')) el.removeAttribute(a.name)
        else if ((n === 'href' || n === 'xlink:href') && !a.value.startsWith('#')) el.removeAttribute(a.name)
      }
    }
    root.removeAttribute('width'); root.removeAttribute('height')
    const out = new XMLSerializer().serializeToString(root)
    return out.length > 3 ? out : null
  } catch { return null }
}

function DiagramView({ v }: { v: Extract<Visual, { kind: 'diagram' }> }) {
  const { t } = useSn()
  const svg = useMemo(() => cleanSvg(v.svg), [v.svg])
  if (!svg) {
    return (
      <div className="sn-fallback">
        <p className="sn-caption">{t('diagram.failed')}</p>
        {v.fallback.kind === 'list' ? <ul className="sn-list">{v.fallback.items.map((x, i) => <li key={i} dir="auto">{x}</li>)}</ul> : (
          <div className="sn-tablewrap"><table className="sn-table">
            <thead><tr>{v.fallback.columns.map((c, i) => <th key={i} scope="col" dir="auto">{c}</th>)}</tr></thead>
            <tbody>{v.fallback.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} dir="auto">{c}</td>)}</tr>)}</tbody>
          </table></div>
        )}
      </div>
    )
  }
  return <div className="sn-diagram" role="img" aria-label={v.alt || v.title} dangerouslySetInnerHTML={{ __html: svg }} />
}
