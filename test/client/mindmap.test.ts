import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layoutMindmap, wrapLabel } from '../../src/client/logic/mindmap.ts'

test('[REQ-09.5] mind map puts the central idea in the middle with one branch per subtopic', () => {
  const L = layoutMindmap({ center: 'Center', branches: [{ label: 'A', children: [{ label: 'a1' }] }, { label: 'B', children: [] }, { label: 'C', children: [] }, { label: 'D', children: [] }] })
  const c = L.nodes.find((n) => n.level === 0)!
  assert.ok(Math.abs(c.x - L.width / 2) < L.width * 0.2)
  assert.ok(Math.abs(c.y - L.height / 2) < L.height * 0.2)
  assert.equal(L.nodes.filter((n) => n.level === 1).length, 4)
  assert.equal(L.edges.length, 5)
  for (const n of L.nodes) { assert.ok(n.x - n.w / 2 >= 0 && n.x + n.w / 2 <= L.width); assert.ok(n.y - n.h / 2 >= 0 && n.y + n.h / 2 <= L.height) }
})

test('[REQ-09.5] long labels wrap to at most the line limit with an ellipsis', () => {
  const lines = wrapLabel('a very long label that does not fit in two short lines at all', 16, 2)
  assert.equal(lines.length, 2)
  assert.ok(lines[1].endsWith('…'))
})
