import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { SnError } from '../../src/host/contracts.ts'
import { readSource, readerConfig } from '../../src/host/readers/index.ts'
import { bytes, fakeFetch, fx, fxBytes, fxJson, html, installFakeDns, json, makeDeps } from './helpers.ts'
import type { Route } from './helpers.ts'

before(() => { installFakeDns(); readerConfig.fileParsing = 'in-process' })
const page = (host: string, file: string): Route => ({ host, reply: (_u, init) => {
  assert.match(String((init.headers as any)['user-agent']), /Chrome\//, 'articles use a browser User-Agent')
  return html(fx('articles/' + file))
} })
const art = (url: string) => ({ kind: 'article' as const, url, file: null })

test('[REQ-04.2] Medium article: main text, title, author and date; no navigation or reading-time junk', async () => {
  const r = await readSource(art('https://karpathy.medium.com/software-2-0-a64152b37c35'), makeDeps(fakeFetch([page('karpathy.medium.com', 'medium-free.html')])))
  assert.equal(r.title, 'Synthetic Article')
  assert.equal(r.author, 'Ada Example')
  assert.equal(r.publishedAt, '2024-01-02T03:04:05.000Z')
  assert.ok(r.text.length > 1000, String(r.text.length))
  assert.match(r.text, /Este é um parágrafo sintético/)
  assert.doesNotMatch(r.text, /min read|Press enter or click/)
  assert.equal(r.truncated, false)
  assert.equal(r.embed, null)
})

test('[REQ-04.2] member-only Medium and paid Substack posts are kept but marked truncated', async () => {
  const m = await readSource(art('https://medium.com/@recep.zengin908/x-6886c88883cc'), makeDeps(fakeFetch([page('medium.com', 'medium-member-only.html')])))
  assert.equal(m.truncated, true)
  assert.equal(m.author, 'Pessoa Sintética')
  const s = await readSource(art('https://newsletter.pragmaticengineer.com/p/what-is-a-software-factory'), makeDeps(fakeFetch([page('newsletter.pragmaticengineer.com', 'substack-paid-preview.html')])))
  assert.equal(s.truncated, true)
  const free = await readSource(art('https://www.oneusefulthing.org/p/the-organizational-ai-gap'), makeDeps(fakeFetch([page('www.oneusefulthing.org', 'substack-free.html')])))
  assert.equal(free.truncated, false)
  assert.equal(free.author, 'Autora Livre')
  assert.equal(free.siteName, 'Boletim Sintético')
})

test('[REQ-04.2] news and blog pages: JSON-LD metadata, or the Readability byline when there is none', async () => {
  const ars = await readSource(art('https://arstechnica.com/security/2026/12/critical-windows-vulnerability-is-under-mass-exploitation-by-dozens-of-adversaries/'), makeDeps(fakeFetch([page('arstechnica.com', 'news-arstechnica.html')])))
  assert.equal(ars.author, 'Repórter Sintético')
  assert.equal(ars.publishedAt, '2024-05-06T07:08:09.000Z')
  assert.match(ars.text, /Uma abertura sintética/)
  const mf = await readSource(art('https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html'), makeDeps(fakeFetch([page('martinfowler.com', 'blog-martinfowler-no-jsonld.html')])))
  assert.equal(mf.author, 'By Autora de Exemplo')
  assert.equal(mf.publishedAt, null)
  assert.match(mf.title ?? '', /Spec-Driven-Development/)
  const gh = await readSource(art('https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/'), makeDeps(fakeFetch([page('github.blog', 'blog-github.html')])))
  assert.equal(gh.author, 'Autor Sintético')
  assert.match(gh.text, /^Agentes de código podem trabalhar/)
})

test('[REQ-04.2] dev.to is read through its public API (Markdown), with the page as fallback', async () => {
  const url = 'https://dev.to/maame-codes/be-honest-how-much-of-your-code-did-ai-write-in-2026-i-asked-a-room-full-of-developers-first-58n1'
  const f = fakeFetch([{ host: 'dev.to', path: /^\/api\/articles\//, reply: () => json(fxJson('articles/devto-api.json')) }])
  const r = await readSource(art(url), makeDeps(f))
  assert.match(r.text, /^Abertura sintética do artigo API/)
  assert.equal(r.siteName, 'DEV Community')
  assert.equal(r.author, 'Autor API Sintético ')
  assert.equal(f.calls.length, 1)
  const f2 = fakeFetch([{ host: 'dev.to', path: /^\/api\//, reply: () => new Response('{}', { status: 500 }) }, page('dev.to', 'devto.html')])
  const r2 = await readSource(art(url), makeDeps(f2))
  assert.match(r2.text, /Abertura sintética do artigo HTML/)
})

test('[REQ-04.2] a link to a PDF is read as a document; images and unknown types are unsupported', async () => {
  const f = fakeFetch([
    { host: 'files.example', path: '/paper.pdf', reply: () => bytes(fxBytes('files/sample.pdf'), 'application/pdf') },
    { host: 'files.example', path: '/pic.png', reply: () => bytes(fxBytes('files/image.png'), 'image/png') },
  ])
  const r = await readSource({ kind: 'web', url: 'https://files.example/paper.pdf', file: null }, makeDeps(f))
  assert.equal(r.pages?.length, 3)
  assert.equal(r.title, 'Spec-driven notes')
  await assert.rejects(readSource({ kind: 'web', url: 'https://files.example/pic.png', file: null }, makeDeps(f)), (e: unknown) => e instanceof SnError && e.code === 'unsupported')
})

test('[REQ-04.11] an empty page fails with no_text; HTTP errors keep their reason', async () => {
  const f = fakeFetch([
    { host: 'empty.example', reply: () => html('<html><body><nav>menu</nav></body></html>') },
    { host: 'gone.example', reply: () => new Response('nope', { status: 404 }) },
    { host: 'medium.com', reply: () => new Response('blocked', { status: 403 }) },
  ])
  await assert.rejects(readSource(art('https://empty.example/blog/x'), makeDeps(f)), (e: unknown) => e instanceof SnError && e.code === 'no_text')
  await assert.rejects(readSource(art('https://gone.example/blog/x'), makeDeps(f)), (e: unknown) => e instanceof SnError && e.code === 'not_found')
  await assert.rejects(readSource(art('https://medium.com/@a/b-1'), makeDeps(f)), (e: unknown) => e instanceof SnError && e.code === 'forbidden')
})