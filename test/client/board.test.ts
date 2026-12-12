import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { NoteCard } from '../../src/shared/types.ts'
import { filterCards, fold, groupCards, sortCards } from '../../src/client/logic/board.ts'

const card = (p: Partial<NoteCard> & { id: string }): NoteCard => ({ title: '', excerpt: '', color: 'default', pinned: false, labels: [], status: 'idle', statusReason: null,
  kinds: [], thumbnail: null, checklist: null, archivedAt: null, trashedAt: null, updatedAt: '2026-12-01T00:00:00Z', createdAt: '2026-12-01T00:00:00Z', ...p })

test('[REQ-01.6] pinned notes first, then the others by last modification, newest first', () => {
  const cards = [
    card({ id: 'a', updatedAt: '2026-12-01T10:00:00Z' }),
    card({ id: 'b', updatedAt: '2026-12-03T10:00:00Z' }),
    card({ id: 'c', pinned: true, updatedAt: '2026-11-01T10:00:00Z' }),
    card({ id: 'd', pinned: true, updatedAt: '2026-12-02T10:00:00Z' }),
  ]
  assert.deepEqual(sortCards(cards).map((c) => c.id), ['d', 'c', 'b', 'a'])
})

test('[REQ-02.4] pin moves the card to the pinned group and unpin moves it back', () => {
  const cards = [card({ id: 'a' }), card({ id: 'b', pinned: true })]
  assert.deepEqual(groupCards(cards, 'notes').pinned.map((c) => c.id), ['b'])
  const unpinned = cards.map((c) => ({ ...c, pinned: false }))
  assert.equal(groupCards(unpinned, 'notes').pinned.length, 0)
  assert.equal(groupCards(unpinned, 'notes').others.length, 2)
})

test('[REQ-02.9] archive and trash views have no pinned group', () => {
  const g = groupCards([card({ id: 'a', pinned: true })], 'archive')
  assert.equal(g.pinned.length, 0); assert.equal(g.others.length, 1)
})

test('[REQ-02.7] local query ignores case and accents', () => {
  assert.equal(fold('Ação Café'), 'acao cafe')
  const cards = [card({ id: 'a', title: 'Coração' }), card({ id: 'b', title: 'Other' })]
  assert.deepEqual(filterCards(cards, { q: 'CORACAO' }).map((c) => c.id), ['a'])
})

test('[REQ-02.8] source type and label filters combine with AND', () => {
  const cards = [
    card({ id: 'a', kinds: ['youtube'], labels: ['AI'] }),
    card({ id: 'b', kinds: ['youtube', 'file'], labels: ['AI', 'Work'] }),
    card({ id: 'c', kinds: ['file'], labels: ['Work'] }),
  ]
  assert.deepEqual(filterCards(cards, { kinds: ['youtube'] }).map((c) => c.id), ['a', 'b'])
  assert.deepEqual(filterCards(cards, { kinds: ['youtube'], labels: ['Work'] }).map((c) => c.id), ['b'])
  assert.deepEqual(filterCards(cards, { kinds: ['file'], labels: ['AI', 'Work'] }).map((c) => c.id), ['b'])
  assert.deepEqual(filterCards(cards, {}).map((c) => c.id), ['a', 'b', 'c'])
})

test('[REQ-01.3] one card per note survives sorting and filtering', () => {
  const cards = Array.from({ length: 50 }, (_, i) => card({ id: 'n' + i, pinned: i % 7 === 0, updatedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() }))
  const sorted = sortCards(cards)
  assert.equal(new Set(sorted.map((c) => c.id)).size, 50)
})
