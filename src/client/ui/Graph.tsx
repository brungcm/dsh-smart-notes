/** Graph view (REQ-10.6–10.9): d3-force on a canvas, user links and agent relations in distinct labelled styles, filters. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force'
import type { Graph, GraphEdge, GraphNode, Project, SourceKind } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { call } from '../api.ts'
import { degree, filterGraph } from '../logic/graph.ts'
import { useSn } from './context.tsx'
import { KIND_ICON, Tag, Waypoints } from './icons.tsx'
import { Button, Chip, Empty, Select, Spinner } from './kit.tsx'
import { reduceMotion, resolveColor, useThemeRev } from './SummaryView.tsx'

type SimNode = GraphNode & SimulationNodeDatum & { deg: number }
type SimEdge = SimulationLinkDatum<SimNode> & { origin: GraphEdge['origin'] }
const KINDS: SourceKind[] = ['youtube', 'x', 'instagram', 'article', 'web', 'file']

export function GraphView() {
  const sn = useSn()
  const { t } = sn
  const [graph, setGraph] = useState<Graph | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [labels, setLabels] = useState<string[]>([])
  const [kinds, setKinds] = useState<SourceKind[]>([])
  const [projectId, setProjectId] = useState('')

  useEffect(() => { call('projects.list', {}).then((r) => setProjects(r.projects)).catch(() => undefined) }, [])
  useEffect(() => {
    let alive = true
    call('graph', { ...(labels.length ? { labels } : {}), ...(kinds.length ? { kinds } : {}), ...(projectId ? { projectId } : {}) })
      .then((g) => { if (alive) { setGraph(g); setError(null) } }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)) })
    return () => { alive = false }
  }, [labels, kinds, projectId])
  const shown = useMemo(() => (graph ? filterGraph(graph, { labels, kinds, projectId: projectId || null }) : null), [graph, labels, kinds, projectId])
  const allLabels = useMemo(() => [...new Set([...(graph?.nodes.flatMap((n) => n.labels) ?? []), ...sn.labels])].sort(), [graph, sn.labels])

  return (
    <div className="sn-graphview">
      <div className="sn-pagehead">
        <div className="sn-h1">{t('graph.title')}</div>
        <div className="sn-legend" aria-label={t('graph.legend')} role="group">
          <span className="sn-legend__item"><svg width="28" height="8" aria-hidden><line x1="1" y1="4" x2="27" y2="4" className="sn-legend__link" /></svg>{t('graph.userLink')}</span>
          <span className="sn-legend__item"><svg width="28" height="8" aria-hidden><line x1="1" y1="4" x2="27" y2="4" className="sn-legend__agent" /></svg>{t('graph.agentRelation')}</span>
        </div>
      </div>
      <div className="sn-filters" role="group" aria-label={t('graph.filters')}>
        {KINDS.map((k) => (
          <Chip key={k} icon={KIND_ICON[k]} pressed={kinds.includes(k)} onClick={() => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]))}>{t(('kind.' + k) as Key)}</Chip>
        ))}
        {allLabels.map((l) => <Chip key={l} icon={Tag} pressed={labels.includes(l)} onClick={() => setLabels((ls) => (ls.includes(l) ? ls.filter((x) => x !== l) : [...ls, l]))}>{l}</Chip>)}
        {projects.length > 0 && (
          <Select value={projectId} onChange={setProjectId} label={t('graph.project')} className="sn-select--chip">
            <option value="">{t('graph.allProjects')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
      </div>
      {error && !graph ? <Empty icon={Waypoints} title={t('common.error', { message: error })} />
        : !shown ? <div className="sn-center"><Spinner label={t('common.loading')} /></div>
          : shown.nodes.length === 0 ? <Empty icon={Waypoints} title={t('graph.empty')} text={t('graph.emptyText')} />
            : <GraphCanvas graph={shown} onOpen={(id) => sn.openNote(id)} />}
    </div>
  )
}

function GraphCanvas({ graph, onOpen }: { graph: Graph; onOpen: (id: string) => void }) {
  const sn = useSn()
  const { t } = sn
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hover, setHover] = useState<SimNode | null>(null)
  const themeRev = useThemeRev()
  const state = useRef<{ nodes: SimNode[]; edges: SimEdge[]; tf: { k: number; x: number; y: number } }>({ nodes: [], edges: [], tf: { k: 1, x: 0, y: 0 } })
  const drawRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const on = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    on()
    const ro = new ResizeObserver(on); ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!size.w || !size.h) return
    const deg = degree(graph)
    const nodes: SimNode[] = graph.nodes.map((n) => ({ ...n, deg: deg.get(n.id) ?? 0 }))
    const edges: SimEdge[] = graph.edges.map((e) => ({ source: e.a, target: e.b, origin: e.origin }))
    state.current.nodes = nodes; state.current.edges = edges
    const sim = forceSimulation(nodes)
      .force('link', forceLink<SimNode, SimEdge>(edges).id((d) => d.id).distance((e) => (e.origin === 'link' ? 110 : 140)))
      .force('charge', forceManyBody().strength(-420))
      .force('center', forceCenter(0, 0))
      .force('x', forceX(0).strength(0.07))
      .force('y', forceY(0).strength(0.1))
      .force('collide', forceCollide(54))
    const fit = () => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
      for (const n of nodes) { a = Math.min(a, n.x ?? 0); b = Math.min(b, n.y ?? 0); c = Math.max(c, n.x ?? 0); d = Math.max(d, n.y ?? 0) }
      const bw = Math.max(1, c - a), bh = Math.max(1, d - b)
      const k = Math.min(1.4, (size.w - 200) / bw, (size.h - 110) / bh)
      state.current.tf = { k, x: size.w / 2 - ((a + c) / 2) * k, y: size.h / 2 - ((b + d) / 2) * k }
    }
    if (reduceMotion()) { sim.stop(); sim.tick(300); fit(); drawRef.current() }
    else sim.on('tick', () => { fit(); drawRef.current() })
    return () => { sim.stop() }
  }, [graph, size])

  useEffect(() => {
    drawRef.current = () => {
      const cv = canvas.current
      if (!cv || !size.w) return
      const dpr = window.devicePixelRatio || 1
      if (cv.width !== Math.round(size.w * dpr)) { cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr) }
      const g = cv.getContext('2d')
      if (!g) return
      const host = wrap.current as HTMLElement
      const c = (e: string) => resolveColor(host, e)
      const accent = c('var(--sn-accent)'), ink2 = c('var(--sn-ink-2)'), ink3 = c('var(--sn-ink-3)'), surface = c('var(--sn-surface)'), soft = c('var(--sn-accent-soft)')
      const font = getComputedStyle(host).fontFamily
      const { nodes, edges, tf } = state.current
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, size.w, size.h)
      g.translate(tf.x, tf.y); g.scale(tf.k, tf.k)
      for (const e of edges) {
        const s = e.source as SimNode, d = e.target as SimNode
        g.beginPath(); g.moveTo(s.x ?? 0, s.y ?? 0); g.lineTo(d.x ?? 0, d.y ?? 0)
        if (e.origin === 'link') { g.setLineDash([]); g.strokeStyle = accent; g.lineWidth = 2 / tf.k }
        else { g.setLineDash([6 / tf.k, 5 / tf.k]); g.strokeStyle = ink3; g.lineWidth = 1.5 / tf.k }
        g.stroke()
      }
      g.setLineDash([])
      const many = nodes.length > 40
      for (const n of nodes) {
        const r = (9 + Math.min(7, n.deg * 1.5)) / Math.sqrt(tf.k)
        g.beginPath(); g.arc(n.x ?? 0, n.y ?? 0, r, 0, Math.PI * 2)
        g.fillStyle = n.color === 'default' ? soft : c('var(--sn-note-' + n.color + ')')
        g.fill()
        g.lineWidth = (hover?.id === n.id ? 3 : 1.5) / tf.k
        g.strokeStyle = hover?.id === n.id ? accent : n.color === 'default' ? accent : ink3
        g.stroke()
        if (!many || n.deg >= 3 || hover?.id === n.id) {
          const label = (n.title || t('card.untitled')).slice(0, 28) + ((n.title || '').length > 28 ? '…' : '')
          g.font = (hover?.id === n.id ? '600 ' : '500 ') + 12.5 / tf.k + 'px ' + font
          g.textAlign = 'center'; g.textBaseline = 'top'
          g.lineWidth = 4 / tf.k; g.strokeStyle = surface; g.strokeText(label, n.x ?? 0, (n.y ?? 0) + r + 4 / tf.k)
          g.fillStyle = hover?.id === n.id ? c('var(--sn-ink)') : ink2; g.fillText(label, n.x ?? 0, (n.y ?? 0) + r + 4 / tf.k)
        }
      }
    }
    drawRef.current()
  }, [size, hover, themeRev, t])

  const pick = (ev: React.MouseEvent): SimNode | null => {
    const rect = canvas.current?.getBoundingClientRect()
    if (!rect) return null
    const { tf, nodes } = state.current
    const x = (ev.clientX - rect.left - tf.x) / tf.k, y = (ev.clientY - rect.top - tf.y) / tf.k
    let best: SimNode | null = null, bd = Infinity
    for (const n of nodes) { const d = Math.hypot((n.x ?? 0) - x, (n.y ?? 0) - y); if (d < bd) { bd = d; best = n } }
    return best && bd < 18 / Math.sqrt(tf.k) ? best : null
  }

  return (
    <div className="sn-graph">
      <div className="sn-graph__canvas" ref={wrap}>
        <canvas ref={canvas} style={{ width: size.w, height: size.h, cursor: hover ? 'pointer' : 'default' }} role="img"
          aria-label={t('graph.canvas', { n: graph.nodes.length, e: graph.edges.length })}
          onMouseMove={(e) => { const n = pick(e); if (n?.id !== hover?.id) setHover(n) }} onMouseLeave={() => setHover(null)}
          onClick={(e) => { const n = pick(e); if (n) onOpen(n.id) }} />
        <p className="sn-graph__hint sn-caption">{t('graph.hint')}</p>
      </div>
      <nav className="sn-graph__list" aria-label={t('graph.nodes')}>
        <ul>
          {state.current.nodes.length === 0 && graph.nodes.map((n) => <li key={n.id}><Button variant="quiet" size="sm" onClick={() => onOpen(n.id)}>{n.title || t('card.untitled')}</Button></li>)}
          {state.current.nodes.map((n) => (
            <li key={n.id}>
              <button type="button" className="sn-graph__node" onFocus={() => setHover(n)} onBlur={() => setHover(null)} onClick={() => onOpen(n.id)}>
                <span dir="auto">{n.title || t('card.untitled')}</span><span className="sn-caption">{t('graph.connections', { n: n.deg })}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
