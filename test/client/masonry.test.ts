import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assignColumns, columnCount, estimateCardHeight } from '../../src/client/logic/masonry.ts'

test('[NFR-02] 1 column below 600 px, 2 from 600, 3 from 1,024, 4 from 1,440', () => {
  assert.equal(columnCount(360), 1); assert.equal(columnCount(599), 1)
  assert.equal(columnCount(600), 2); assert.equal(columnCount(1023), 2)
  assert.equal(columnCount(1024), 3); assert.equal(columnCount(1439), 3)
  assert.equal(columnCount(1440), 4); assert.equal(columnCount(2560), 4)
})

test('[NFR-02] equal heights fill the first row left to right, keeping input order', () => {
  assert.deepEqual(assignColumns([100, 100, 100, 100, 100, 100], 4), [[0, 4], [1, 5], [2], [3]])
})

test('[NFR-02] each card goes to the shortest column, ties to the leftmost', () => {
  const cols = assignColumns([300, 100, 100, 100, 100], 3, 16)
  assert.deepEqual(cols, [[0], [1, 3], [2, 4]])
  // every index appears once and order inside a column is increasing
  const flat = cols.flat().sort((a, b) => a - b)
  assert.deepEqual(flat, [0, 1, 2, 3, 4])
  for (const c of cols) assert.deepEqual([...c].sort((a, b) => a - b), c)
})

test('[NFR-02] fractional heights choose the exact shortest column', () => {
  assert.deepEqual(assignColumns([100.25, 100, 20], 2), [[0], [1, 2]])
})

test('[NFR-02] one column keeps the exact order', () => {
  assert.deepEqual(assignColumns([5, 50, 10], 1), [[0, 1, 2]])
})

test('[REQ-01.4] estimate grows with a thumbnail and with labels', () => {
  const base = { title: 'A note', excerpt: 'x'.repeat(200), thumbnail: null, labels: [], checklist: null, kinds: [] }
  assert.ok(estimateCardHeight({ ...base, thumbnail: 'https://x/y.jpg' }) > estimateCardHeight(base))
  assert.ok(estimateCardHeight({ ...base, labels: ['a'] }) > estimateCardHeight(base))
})
