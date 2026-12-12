import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { SnError } from '../../src/host/contracts.ts'
import { readSource } from '../../src/host/readers/index.ts'
import { dateFromShortcode } from '../../src/host/readers/instagram.ts'
import { fakeFetch, fakeToolEnv, fx, FAKE_YTDLP, html, installFakeDns, makeDeps } from './helpers.ts'
import type { Route } from './helpers.ts'

before(installFakeDns)
function igRoutes(override: Record<string, string> = {}): Route[] {
  return [{ host: 'www.instagram.com', path: /^\/p\/[\w-]+\/embed\/captioned\/$/, reply: (u, init) => {
    const ua = String((init.headers as any)['user-agent'])
    assert.ok(!/Chrome|Safari|Firefox/.test(ua), 'Instagram is read with a non-browser User-Agent: ' + ua)
    const code = u.pathname.split('/')[2]
    if (override[code]) return html(override[code])
    try { return html(fx(`instagram/embed-captioned.${code}.html`)) } catch { return html(fx('instagram/embed-captioned.CxxxxxxxxxX.html')) }
  } }]
}
const ig = (path: string) => ({ kind: 'instagram' as const, url: 'https://www.instagram.com/' + path, file: null })

test('[REQ-04.4] carousel of images: caption, author, date and every image in order', async () => {
  const r = await readSource(ig('p/BoHk1haB5tM/'), makeDeps(fakeFetch(igRoutes())))
  assert.match(r.text, /^Photos by @synthetic_author/)
  assert.ok(r.text.length > 10)
  assert.equal(r.author, 'Synthetic Author (@synthetic_author)')
  assert.equal(r.siteName, 'Instagram')
  assert.equal(r.publishedAt?.slice(0, 16), '2018-09-24T18:08')
  assert.equal(r.media.length, 5)
  assert.ok(r.media.every((m) => m.kind === 'image' && /cdninstagram\.example/.test(m.url) && m.width === 1080))
  assert.deepEqual(r.embed, { provider: 'instagram', id: 'BoHk1haB5tM', url: 'https://www.instagram.com/p/BoHk1haB5tM/' })
})

test('[REQ-04.4] carousel of videos: every video URL with its poster', async () => {
  const r = await readSource(ig('p/BtOvDOfhvRr/'), makeDeps(fakeFetch(igRoutes())))
  assert.equal(r.media.length, 2)
  for (const m of r.media) { assert.equal(m.kind, 'video'); assert.match(m.url, /\.mp4/); assert.ok(m.posterUrl) }
})

test('[REQ-04.4] reel: the video URL comes from yt-dlp, else the post URL is kept', async () => {
  fakeToolEnv({ FAKE_YTDLP_URL: 'https://scontent-fra5-1.cdninstagram.com/o1/v/t2/f2/m86/reel.mp4?x=1' })
  try {
    const r = await readSource(ig('reel/Chunk8-jurw/'), makeDeps(fakeFetch(igRoutes()), { tools: { ytDlp: FAKE_YTDLP, ffmpeg: null } }))
    assert.equal(r.media.length, 1)
    assert.equal(r.media[0].url, 'https://scontent-fra5-1.cdninstagram.com/o1/v/t2/f2/m86/reel.mp4?x=1')
    assert.match(r.text, /Gingerton/)
  } finally { fakeToolEnv({}) }
  const r2 = await readSource(ig('reel/Chunk8-jurw/'), makeDeps(fakeFetch(igRoutes())))
  assert.equal(r2.media[0].url, 'https://www.instagram.com/reel/Chunk8-jurw/')
  assert.equal(r2.media[0].kind, 'video')
})

test('[REQ-04.4] single image post (server-rendered embed): caption, author, image', async () => {
  const r = await readSource(ig('p/BqvsDleB3lV/'), makeDeps(fakeFetch(igRoutes())))
  assert.match(r.text, /^Photo by @synthetic_single\nThis box fits squarely/)
  assert.equal(r.author, '@synthetic_single')
  assert.equal(r.media.length, 1)
  assert.equal(r.media[0].kind, 'image')
  assert.equal(r.publishedAt?.slice(0, 10), '2018-11-29')
})

test('[REQ-04.4] publish date is derived from the shortcode', () => {
  assert.equal(dateFromShortcode('BtOvDOfhvRr')?.slice(0, 19), '2019-01-29T19:29:29')
  assert.equal(dateFromShortcode('Chunk8-jurw')?.slice(0, 13), '2022-08-26T15')
})

test('[REQ-04.14] posts that need login (private, removed, login wall) fail with login_required', async () => {
  const deps = () => makeDeps(fakeFetch(igRoutes({ LOGINWALL1: fx('instagram/login-wall-shell.browser-ua.html') })))
  for (const p of ['p/CxxxxxxxxxX/', 'p/LOGINWALL1/'])
    await assert.rejects(readSource(ig(p), deps()), (e: unknown) => e instanceof SnError && e.code === 'login_required', p)
})
