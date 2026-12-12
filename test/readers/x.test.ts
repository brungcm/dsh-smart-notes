import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { SnError } from '../../src/host/contracts.ts'
import { readSource } from '../../src/host/readers/index.ts'
import { fullPhotoUrl, syndicationToken } from '../../src/host/readers/x.ts'
import { fakeFetch, fxJson, installFakeDns, json, makeDeps } from './helpers.ts'
import type { Route } from './helpers.ts'

before(installFakeDns)
before(() => { process.env.DSH_SMART_NOTES_X_BEARER = 'synthetic-test-only' })

test('[REQ-04.3] extensionless photo paths default to jpg without leaking filename as format', () => {
  assert.equal(fullPhotoUrl('https://pbs.example/media/photo'), 'https://pbs.example/media/photo?format=jpg&name=orig')
  assert.equal(fullPhotoUrl('https://pbs.example/media/photo.png?cache=1'), 'https://pbs.example/media/photo?format=png&name=orig')
})

const SYN: Record<string, string> = {
  '20': 'x/syndication-text-only.20.json',
  '894001459754180609': 'x/syndication-four-photos.894001459754180609.json',
  '1065692031626829824': 'x/syndication-video.1065692031626829824.json',
  '1950259395432239395': 'x/syndication-mixed-video-photos.1950259395432239395.json',
  '1872362712958906460': 'x/syndication-quote-of-gif-photo-note.1872362712958906460.json',
  '2130394749550924055': 'x/syndication-video-quote-note.2130394749550924055.json',
  '1823418177197646104': 'x/syndication-note-three-png.1823418177197646104.json',
  '1492954264909479936': 'x/syndication-tombstone-age-restricted.1492954264909479936.json',
  '1270755918330896395': 'x/syndication-tombstone-protected.1270755918330896395.json',
}
const GQL: Record<string, string> = {
  '1823418177197646104': 'x/graphql-guest-note-three-png.1823418177197646104.json',
  '2130394749550924055': 'x/graphql-guest-video-quote-note.2130394749550924055.json',
}
function xRoutes(o: { guestFails?: boolean } = {}): Route[] {
  return [
    { host: 'cdn.syndication.twimg.com', path: '/tweet-result', reply: (u) => {
      const id = u.searchParams.get('id')!
      assert.equal(u.searchParams.get('token'), syndicationToken(id))
      return SYN[id] ? json(fxJson(SYN[id])) : new Response('', { status: 200, headers: { 'content-type': 'application/json' } })
    } },
    { method: 'POST', host: 'api.x.com', path: '/1.1/guest/activate.json', reply: () => (o.guestFails ? new Response('{"errors":[{"code":88}]}', { status: 429 }) : json({ guest_token: '1999' })) },
    { host: 'x.com', path: /\/TweetResultByRestId$/, reply: (u, init) => {
      assert.equal((init.headers as any)['x-guest-token'], '1999')
      const id = JSON.parse(u.searchParams.get('variables')!).tweetId
      return json(fxJson(GQL[id]))
    } },
  ]
}
const post = (id: string, user = 'u') => ({ kind: 'x' as const, url: `https://x.com/${user}/status/${id}`, file: null })
const rejectsWith = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: unknown) => e instanceof SnError && e.code === code)

test('[REQ-04.3] text-only post: text, author and date', async () => {
  const r = await readSource(post('20', 'jack'), makeDeps(fakeFetch(xRoutes())))
  assert.equal(r.text, 'synthetic text only')
  assert.equal(r.author, 'Sample Author (@sample_author)')
  assert.equal(r.publishedAt, '2020-01-02T03:04:05.000Z')
  assert.equal(r.siteName, 'X')
  assert.deepEqual(r.media, [])
  assert.deepEqual(r.embed, { provider: 'x', id: '20', url: 'https://x.com/i/status/20' })
})

test('[REQ-04.3] post with 4 images: every image at full size, in order', async () => {
  const r = await readSource(post('894001459754180609'), makeDeps(fakeFetch(xRoutes())))
  assert.equal(r.media.length, 4)
  assert.deepEqual(r.media.map((m) => m.url), ['one', 'two', 'three', 'four'].map((k) => `https://pbs.example/media/${k}?format=jpg&name=orig`))
  assert.ok(r.media.every((m) => m.kind === 'image'))
  assert.equal(r.media[0].width, 640)
  assert.ok(!r.text.includes('https://t.co'), 'media t.co link removed')
  assert.equal(r.thumbnailUrl, r.media[0].url)
})

test('[REQ-04.3] video post: highest-bitrate mp4, poster and duration', async () => {
  const r = await readSource(post('1065692031626829824'), makeDeps(fakeFetch(xRoutes())))
  assert.equal(r.media.length, 1)
  assert.equal(r.media[0].kind, 'video')
  assert.equal(r.media[0].url, 'https://media.example/main-high.mp4')
  assert.equal(r.media[0].posterUrl, 'https://pbs.example/posters/main.jpg')
  assert.equal(r.durationS, 65)
})

test('[REQ-04.3] mixed carousel keeps the original order (video first, then photos)', async () => {
  const r = await readSource(post('1950259395432239395'), makeDeps(fakeFetch(xRoutes())))
  assert.equal(r.media[0].kind, 'video')
  assert.ok(r.media.slice(1).every((m) => m.kind === 'image'))
  assert.ok(r.media.length >= 3)
})

test('[REQ-04.3] long post with a quoted post: full text from the guest lookup, quoted text and media included', async () => {
  const f = fakeFetch(xRoutes())
  const r = await readSource(post('2130394749550924055'), makeDeps(f))
  assert.equal(r.truncated, false)
  assert.match(r.text, /Full details at https:\/\/example\.test\/article\//)
  assert.match(r.text, /\[Quoted post by Quoted Author \(@quoted_author\), 2020-01-03\]/)
  assert.equal(r.media[0].kind, 'video')
  const r2 = await readSource(post('1823418177197646104'), makeDeps(fakeFetch(xRoutes())))
  assert.ok(r2.text.length > 2400, 'note tweet full text (' + r2.text.length + ')')
  assert.match(r2.text, /<\|endoftext\|>/, 'HTML entities decoded')
  assert.equal(r2.media.length, 3)
  assert.match(r2.media[0].url, /format=png&name=orig$/)
  const hosts = new Set(f.calls.map((c) => new URL(c.url).hostname))
  assert.deepEqual([...hosts].sort(), ['api.x.com', 'cdn.syndication.twimg.com', 'x.com'], 'only X hosts are contacted (NFR-18)')
})

test('[REQ-04.3] when the guest lookup fails the truncated syndication text is kept and marked truncated', async () => {
  const r = await readSource(post('1872362712958906460'), makeDeps(fakeFetch(xRoutes({ guestFails: true }))))
  assert.equal(r.truncated, true)
  assert.match(r.text, /^Synthetic truncated parent text/)
  assert.match(r.text, /Synthetic quoted media/)
  assert.deepEqual(r.media.map((m) => m.kind), ['video', 'image'], 'quoted post media (GIF as mp4, photo)')
})

test('[REQ-04.14] protected or age-restricted posts fail with login_required; missing posts with not_found', async () => {
  await rejectsWith(readSource(post('1270755918330896395'), makeDeps(fakeFetch(xRoutes()))), 'login_required')
  await rejectsWith(readSource(post('1492954264909479936'), makeDeps(fakeFetch(xRoutes()))), 'login_required')
  await rejectsWith(readSource(post('1111111111111111111'), makeDeps(fakeFetch(xRoutes()))), 'not_found')
})
