import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { SnError } from '../../src/host/contracts.ts'
import { readSource, readerConfig, sniffFile } from '../../src/host/readers/index.ts'
import { MIME } from '../../src/host/readers/mime.ts'
import { FIX, fakeFetch, makeDeps } from './helpers.ts'

before(() => { readerConfig.fileParsing = 'in-process' })
const F = (n: string) => join(FIX, 'files', n)
const file = (name: string, mime: string, path = F(name)) => ({ kind: 'file' as const, url: null, file: { path, name, mime, size: statSync(path).size } })
const deps = () => makeDeps(fakeFetch([]))

test('[REQ-03.3] PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown and HTML files are accepted by their real type', async () => {
  const want: Record<string, string> = { 'sample.pdf': MIME.pdf, 'sample.docx': MIME.docx, 'sample.pptx': MIME.pptx, 'sample.xlsx': MIME.xlsx,
    'sample.csv': MIME.csv, 'sample.txt': MIME.txt, 'sample.md': MIME.md, 'sample.html': MIME.html }
  for (const [n, m] of Object.entries(want)) assert.deepEqual(await sniffFile(F(n), n), { mime: m, accepted: true }, n)
  // the bytes win over a misleading name
  const d = deps()
  copyFileSync(F('sample.pdf'), join(d.tmpDir, 'notes.txt'))
  assert.deepEqual(await sniffFile(join(d.tmpDir, 'notes.txt'), 'notes.txt'), { mime: MIME.pdf, accepted: true })
})

test('[REQ-03.4] images, legacy Office, executables and unknown text types are refused', async () => {
  assert.deepEqual(await sniffFile(F('image.png'), 'image.png'), { mime: 'image/png', accepted: false })
  assert.deepEqual(await sniffFile(F('legacy.doc'), 'legacy.doc'), { mime: 'application/x-ole-storage', accepted: false })
  assert.equal((await sniffFile(F('fake.pdf.exe'), 'fake.pdf')).accepted, false)
  const d = deps()
  copyFileSync(F('sample.txt'), join(d.tmpDir, 'data.json'))
  assert.equal((await sniffFile(join(d.tmpDir, 'data.json'), 'data.json')).accepted, false)
  await assert.rejects(readSource(file('image.png', 'image/png'), d), (e: unknown) => e instanceof SnError && e.code === 'unsupported')
})

test('[REQ-04.8] PDF text is extracted page by page with page numbers', async () => {
  const r = await readSource(file('sample.pdf', MIME.pdf), deps())
  assert.equal(r.title, 'Spec-driven notes')
  assert.equal(r.author, 'Smart Notes Test')
  assert.deepEqual(r.pages!.map((p) => p.page), [1, 2, 3])
  assert.equal(r.pages![0].text, 'Hello PDF page one\nSpecs come before code.')
  assert.equal(r.pages![2].text, 'Third page text\nTests cite requirement IDs.')
  assert.match(r.text, /\[Page 3\]\nThird page text/)
})

test('[REQ-04.9] a PDF page without a text layer is marked noText', async () => {
  const r = await readSource(file('sample.pdf', MIME.pdf), deps())
  assert.deepEqual(r.pages![1], { page: 2, text: '', noText: true })
  assert.equal(r.pages![0].noText, false)
})

test('[REQ-04.8] the PDF is parsed in a worker thread off the DSH event loop', async () => {
  readerConfig.fileParsing = 'worker'
  try {
    const r = await readSource(file('sample.pdf', MIME.pdf), deps())
    assert.equal(r.pages!.length, 3)
    assert.equal(r.pages![1].noText, true)
  } finally { readerConfig.fileParsing = 'in-process' }
})

test('[REQ-03.3] DOCX, PPTX (slides in order with notes), XLSX, CSV, Markdown, TXT and HTML are read', async () => {
  const docx = await readSource(file('sample.docx', MIME.docx), deps())
  assert.equal(docx.title, 'Docx Title'); assert.equal(docx.author, 'Ana Writer')
  assert.equal(docx.text, '# Agentic coding\n\nFirst paragraph about specs.\n\nSecond paragraph & tests.')
  const pptx = await readSource(file('sample.pptx', MIME.pptx), deps())
  assert.deepEqual(pptx.pages, [
    { page: 1, text: 'Opening slide\nWhy specs matter\n\nSpeaker notes:\nSay hello to the audience', noText: false },
    { page: 2, text: 'Closing slide', noText: false }])
  const xlsx = await readSource(file('sample.xlsx', MIME.xlsx), deps())
  assert.match(xlsx.text, /## Sheet: Results\n\n\| Model \| Score \|\n\| --- \| --- \|\n\| alpha \| 91 \|/)
  assert.match(xlsx.text, /second \\\| sheet/)
  const csv = await readSource(file('sample.csv', MIME.csv), deps())
  assert.equal(csv.text, '| name | city | quote |\n| --- | --- | --- |\n| Ana | Lisboa | says "hi"; twice |\n| Bo | Berlin | plain |')
  const md = await readSource(file('sample.md', MIME.md), deps())
  assert.equal(md.title, 'Markdown Title')
  const txt = await readSource(file('sample.txt', MIME.txt), deps())
  assert.equal(txt.text, 'Plain text file.\nSecond line.'); assert.equal(txt.title, 'sample')
  const h = await readSource(file('sample.html', MIME.html), deps())
  assert.equal(h.title, 'Local HTML Page'); assert.equal(h.author, 'Html Author')
  assert.doesNotMatch(h.text, /menu/)
})

test('[REQ-03.3] large spreadsheets are capped and marked truncated', async () => {
  const saved = readerConfig.maxSheetRows
  readerConfig.maxSheetRows = 1
  try {
    const r = await readSource(file('sample.xlsx', MIME.xlsx), deps())
    assert.equal(r.truncated, true)
    assert.doesNotMatch(r.text, /beta/)
  } finally { readerConfig.maxSheetRows = saved }
})

test('[NFR-08] file parsing past the file deadline fails with timeout', async () => {
  const saved = readerConfig.timeouts.file
  readerConfig.fileParsing = 'worker'
  readerConfig.timeouts.file = 1
  try {
    await assert.rejects(readSource(file('sample.pdf', MIME.pdf), deps()), (e: unknown) => e instanceof SnError && e.code === 'timeout')
  } finally { readerConfig.timeouts.file = saved; readerConfig.fileParsing = 'in-process' }
})
