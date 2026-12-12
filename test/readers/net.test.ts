import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { SnError } from '../../src/host/contracts.ts'
import { safeFetch, isPrivateAddress, assertPublicUrl } from '../../src/host/readers/net.ts'
import { readSource, readerConfig } from '../../src/host/readers/index.ts'
import { fakeFetch, installFakeDns, html, hang, makeDeps } from './helpers.ts'

before(installFakeDns)
const sig = () => new AbortController().signal
const code = async (p: Promise<unknown>) => { try { await p; return 'resolved' } catch (e) { return e instanceof SnError ? e.code : 'non-SnError: ' + String(e) } }

test('[NFR-18] fetch wrapper refuses loopback, private, link-local and ULA addresses before any request', async () => {
  const f = fakeFetch([{ reply: () => html('<p>never</p>') }])
  for (const u of ['http://127.0.0.1/', 'http://10.1.2.3/x', 'http://192.168.0.10/', 'http://172.16.5.4/', 'http://169.254.169.254/latest/meta-data',
    'http://[::1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[::ffff:127.0.0.1]/', 'http://localhost:3080/', 'http://printer.local/',
    'https://intranet.private.test/', 'https://db.v6private.test/']) {
    assert.equal(await code(safeFetch(f, u, { signal: sig(), maxBytes: 1000 })), 'forbidden', u)
  }
  assert.equal(f.calls.length, 0)
  assert.equal(isPrivateAddress('8.8.8.8'), false)
  assert.equal(isPrivateAddress('2606:4700::1111'), false)
})

test('[NFR-18] every redirect hop is re-checked and at most 5 redirects are followed', async () => {
  const f = fakeFetch([
    { host: 'public.example', path: '/to-private', reply: () => new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin' } }) },
    { host: 'public.example', path: /^\/loop/, reply: (u) => new Response(null, { status: 301, headers: { location: '/loop' + (Number(u.pathname.slice(5) || 0) + 1) } }) },
    { host: 'public.example', path: '/ok', reply: () => new Response(null, { status: 302, headers: { location: 'https://other.example/final' } }) },
    { host: 'other.example', path: '/final', reply: () => html('<p>final</p>') },
  ])
  assert.equal(await code(safeFetch(f, 'https://public.example/to-private', { signal: sig(), maxBytes: 1000 })), 'forbidden')
  assert.ok(!f.calls.some((c) => c.url.includes('192.168')))
  assert.equal(await code(safeFetch(f, 'https://public.example/loop', { signal: sig(), maxBytes: 1000 })), 'network')
  assert.equal(f.calls.filter((c) => c.url.includes('/loop')).length, 6)
  const r = await safeFetch(f, 'https://public.example/ok', { signal: sig(), maxBytes: 1000 })
  assert.equal(r.url, 'https://other.example/final')
  assert.equal(r.text(), '<p>final</p>')
})

test('[NFR-18] URLs with credentials or non-http schemes are refused', async () => {
  const f = fakeFetch([])
  assert.equal(await code(assertPublicUrl('https://user:pw@example.com/')), 'forbidden')
  assert.equal(await code(assertPublicUrl('file:///etc/passwd')), 'unsupported')
  assert.equal(await code(assertPublicUrl('gopher://example.com/')), 'unsupported')
  assert.equal(f.calls.length, 0)
})

test('[REQ-04.11] HTTP failures map to reason codes', async () => {
  const f = fakeFetch([{ host: 'status.example', reply: (u) => new Response('x', { status: Number(u.pathname.slice(1)) }) }])
  const m: Record<string, string> = { 401: 'login_required', 403: 'forbidden', 404: 'not_found', 410: 'not_found', 429: 'http_429', 500: 'http_500', 503: 'http_503' }
  for (const [s, c] of Object.entries(m)) assert.equal(await code(safeFetch(f, 'https://status.example/' + s, { signal: sig(), maxBytes: 100 })), c, s)
  const net = fakeFetch([{ reply: () => { throw new TypeError('fetch failed') } }])
  assert.equal(await code(safeFetch(net, 'https://down.example/', { signal: sig(), maxBytes: 100 })), 'network')
})

test('[REQ-04.11] bodies over the byte cap fail with too_large (or are truncated when allowed)', async () => {
  const big = 'a'.repeat(5000)
  const f = fakeFetch([{ reply: () => new Response(big, { headers: { 'content-type': 'text/plain' } }) }])
  assert.equal(await code(safeFetch(f, 'https://big.example/', { signal: sig(), maxBytes: 1000 })), 'too_large')
  const r = await safeFetch(f, 'https://big.example/', { signal: sig(), maxBytes: 1000, overflow: 'truncate' })
  assert.equal(r.bytes.length, 1000); assert.equal(r.truncated, true)
})

test('[NFR-08] a hanging request stops with reason timeout', async () => {
  const f = fakeFetch([{ reply: hang }])
  const t0 = Date.now()
  assert.equal(await code(safeFetch(f, 'https://slow.example/', { signal: sig(), maxBytes: 100, timeoutMs: 50 })), 'timeout')
  assert.ok(Date.now() - t0 < 2000)
})

test('[NFR-08] readSource enforces the per-kind deadline and marks the source timeout', async () => {
  const saved = { ...readerConfig.timeouts }
  readerConfig.timeouts.page = 80
  readerConfig.timeouts.request = 10_000
  try {
    const f = fakeFetch([{ reply: hang }])
    const t0 = Date.now()
    assert.equal(await code(readSource({ kind: 'article', url: 'https://slow.example/2026/12/post', file: null }, makeDeps(f))), 'timeout')
    assert.ok(Date.now() - t0 < 3000)
    // the user cancelling is reported as cancelled, not timeout
    const ctl = new AbortController()
    const p = readSource({ kind: 'web', url: 'https://slow.example/x', file: null }, makeDeps(f, { signal: ctl.signal }))
    setTimeout(() => ctl.abort(), 10)
    readerConfig.timeouts.page = 10_000
    assert.equal(await code(p), 'cancelled')
  } finally { Object.assign(readerConfig.timeouts, saved) }
})
