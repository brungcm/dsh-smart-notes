import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Note } from '../../src/shared/types.ts'
import { buildExportHtml, exportFileName, inertSvg } from '../../src/client/logic/exportHtml.ts'
import { makeT } from '../../src/client/i18n/index.ts'
import { NOTES, CONTENT, RELATIONS, TIPS } from '../harness/fixtures.ts'

const t = makeT('en')
const yt = NOTES.find((n) => n.id === 'n-yt') as Note
const html = buildExportHtml({ t, intl: 'en', note: yt, content: CONTENT['n-yt'], relations: RELATIONS['n-yt'], tips: TIPS.filter((x) => x.noteId === 'n-yt'),
  tokens: { '--sn-ink': 'rgba(15,17,21,1)', '--sn-accent': 'rgba(77,107,254,1)', '--sn-surface': 'rgba(255,255,255,1)' },
  charts: { 0: 'data:image/png;base64,iVBORw0KGgo=' }, images: {}, generatedAt: '2026-12-11T12:00:00Z' })

test('[REQ-13.3] export is one self-contained HTML document with inline CSS', () => {
  assert.ok(html.startsWith('<!doctype html>'))
  assert.match(html, /<style>[\s\S]*--sn-ink:rgba\(15,17,21,1\)/)
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /<link[^>]+stylesheet/i)
  assert.doesNotMatch(html, /\s(src|srcset)="https?:/i, 'no network resources')
  assert.doesNotMatch(html, /url\(\s*['"]?https?:/i)
  assert.match(html, /Content-Security-Policy/)
})

test('[REQ-13.3] charts become PNG data URLs and diagrams stay inline SVG', () => {
  assert.match(html, /<img class="chart"[^>]+src="data:image\/png;base64,/)
  assert.match(html, /<div class="diagram"[^>]*><svg/)
})

test('[REQ-13.1] export keeps the detail order: executive, objective, summary, related, user text, content, tips', () => {
  const order = ['Executive summary', 'For your objective', '>Summary ', 'Related notes', 'Your note', 'Extracted content', '>Tips<'].map((s) => html.indexOf(s))
  for (const i of order) assert.ok(i > 0)
  assert.deepEqual([...order].sort((a, b) => a - b), order)
})

test('[REQ-07.5] a chart without its image falls back to a data table', () => {
  const h = buildExportHtml({ t, intl: 'en', note: yt, content: [], relations: [], tips: [], tokens: {}, charts: {}, images: {}, generatedAt: '2026-12-11T12:00:00Z' })
  assert.match(h, /<table><thead><tr><th>Label<\/th><th>Defects<\/th>/)
})

test('[NFR-16] export strips scripts, handlers and remote links from SVG; user text is escaped', () => {
  const s = inertSvg('<svg><script>alert(1)</script><a href="https://evil"><rect onclick="x()"/></a><use href="#ok"/></svg>')
  assert.doesNotMatch(s, /script|onclick|evil/)
  assert.match(s, /href="#ok"/)
  const evil = { ...yt, title: '<img src=x onerror=alert(1)>', summary: null, sources: [] } as Note
  const h = buildExportHtml({ t, intl: 'en', note: evil, content: [], relations: [], tips: [], tokens: {}, charts: {}, images: {}, generatedAt: '2026-12-11T12:00:00Z' })
  assert.doesNotMatch(h, /<img src=x/)
  assert.equal(exportFileName('a/b: c?'), 'a b c.html')
})
