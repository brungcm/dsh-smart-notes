import { test } from 'node:test'
import assert from 'node:assert/strict'
import { insertLink, openLinkQuery, parseBody, toDisplay, toStored } from '../../src/client/logic/wikilinks.ts'

test('[REQ-10.4] typing [[ opens a title query with the text typed after it', () => {
  assert.deepEqual(openLinkQuery('See [[Spec', 10), { start: 4, query: 'Spec' })
  assert.equal(openLinkQuery('See [[Spec]] done', 17), null)
  assert.equal(openLinkQuery('no link', 7), null)
})

test('[REQ-10.11] selecting a title inserts a link that is stored with the note id', () => {
  const r = insertLink('See [[Spe', 9, 'Specification by example')
  assert.equal(r.text, 'See [[Specification by example]]')
  assert.equal(toStored(r.text, { 'Specification by example': 'n-art' }), 'See [[n-art|Specification by example]]')
})

test('[REQ-10.11] stored links show as titles in the editor and round-trip', () => {
  const stored = 'A [[n1|One]] and [[n2|Two]].'
  const d = toDisplay(stored)
  assert.equal(d.text, 'A [[One]] and [[Two]].')
  assert.equal(toStored(d.text, d.map), stored)
})

test('[REQ-13.2] read-only body splits text, wikilinks and URLs', () => {
  const parts = parseBody('Go to https://x.com/a. Then [[n1|One]].')
  assert.deepEqual(parts.map((p) => p.kind), ['text', 'url', 'text', 'link', 'text'])
  assert.equal((parts[1] as { url: string }).url, 'https://x.com/a')
})
