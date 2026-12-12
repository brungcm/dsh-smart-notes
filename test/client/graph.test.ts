import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Graph } from '../../src/shared/types.ts'
import { filterGraph } from '../../src/client/logic/graph.ts'

const g: Graph = {
  nodes: [
    { id: 'a', title: 'A', kinds: ['youtube'], labels: ['AI'], projectIds: ['p1'], color: 'default' },
    { id: 'b', title: 'B', kinds: ['file'], labels: ['AI', 'Work'], projectIds: [], color: 'mint' },
    { id: 'c', title: 'C', kinds: ['youtube'], labels: [], projectIds: ['p1'], color: 'default' },
  ],
  edges: [
    { a: 'a', b: 'b', origin: 'link', score: null, reason: null },
    { a: 'a', b: 'c', origin: 'agent', score: 70, reason: 'x' },
    { a: 'c', b: 'a', origin: 'agent', score: 70, reason: 'x' },
  ],
}

test('[REQ-10.6] one node per note and one edge per link or relation (duplicates collapse)', () => {
  const f = filterGraph(g, {})
  assert.equal(f.nodes.length, 3)
  assert.equal(f.edges.length, 2)
})

test('[REQ-10.9] filters by label, source type and project keep only matching nodes and their edges', () => {
  assert.deepEqual(filterGraph(g, { labels: ['AI'] }).nodes.map((n) => n.id), ['a', 'b'])
  assert.equal(filterGraph(g, { labels: ['AI'] }).edges.length, 1)
  assert.deepEqual(filterGraph(g, { kinds: ['youtube'] }).nodes.map((n) => n.id), ['a', 'c'])
  assert.deepEqual(filterGraph(g, { projectId: 'p1', labels: ['AI'] }).nodes.map((n) => n.id), ['a'])
  assert.equal(filterGraph(g, { projectId: 'p1', labels: ['AI'] }).edges.length, 0)
})
