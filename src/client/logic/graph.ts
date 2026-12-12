/** Graph filters (REQ-10.6, 10.9). Pure. */
import type { Graph, SourceKind } from '../../shared/types.ts'

export interface GraphFilter { labels?: string[]; kinds?: SourceKind[]; projectId?: string | null }

/** Keeps nodes matching every selected filter and the edges whose two ends remain. */
export function filterGraph(g: Graph, f: GraphFilter): Graph {
  const nodes = g.nodes.filter((n) =>
    (f.labels ?? []).every((l) => n.labels.includes(l)) &&
    (f.kinds ?? []).every((k) => n.kinds.includes(k)) &&
    (!f.projectId || n.projectIds.includes(f.projectId)))
  const ids = new Set(nodes.map((n) => n.id))
  const seen = new Set<string>()
  const edges = g.edges.filter((e) => {
    if (!ids.has(e.a) || !ids.has(e.b) || e.a === e.b) return false
    const key = (e.a < e.b ? e.a + '|' + e.b : e.b + '|' + e.a) + '|' + e.origin
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { nodes, edges }
}

export function degree(g: Graph): Map<string, number> {
  const d = new Map<string, number>()
  for (const e of g.edges) { d.set(e.a, (d.get(e.a) ?? 0) + 1); d.set(e.b, (d.get(e.b) ?? 0) + 1) }
  return d
}
