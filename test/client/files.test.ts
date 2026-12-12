import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ACCEPTED_LABEL, MAX_MB, checkFile } from '../../src/client/logic/files.ts'

test('[REQ-03.3] PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown and HTML are accepted', () => {
  for (const n of ['a.pdf', 'b.DOCX', 'c.pptx', 'd.xlsx', 'e.csv', 'f.txt', 'g.md', 'h.markdown', 'i.html', 'j.htm']) assert.deepEqual(checkFile({ name: n, size: 10 }), { ok: true }, n)
})

test('[REQ-03.4] other types are refused', () => {
  for (const n of ['a.png', 'b.mp4', 'c.exe', 'noext']) assert.deepEqual(checkFile({ name: n, size: 10 }), { ok: false, reason: 'type' }, n)
})

test('[REQ-03.5] files over 50 MB are refused', () => {
  assert.deepEqual(checkFile({ name: 'big.pdf', size: 50 * 1024 * 1024 + 1 }), { ok: false, reason: 'size' })
  assert.deepEqual(checkFile({ name: 'ok.pdf', size: 50 * 1024 * 1024 }), { ok: true })
})

test('[REQ-03.12] the refusal message data names the accepted types and the limit', () => {
  assert.equal(MAX_MB, 50)
  for (const t of ['PDF', 'DOCX', 'PPTX', 'XLSX', 'CSV', 'TXT', 'Markdown', 'HTML']) assert.ok(ACCEPTED_LABEL.includes(t))
})
