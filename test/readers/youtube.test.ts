import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SnError } from '../../src/host/contracts.ts'
import { readSource, transcribeMedia } from '../../src/host/readers/index.ts'
import { captionCandidates, originalLanguage } from '../../src/host/readers/youtube.ts'
import { fakeFetch, fakeToolEnv, fakeTranscriber, fxJson, fx, FIX, FAKE_YTDLP, installFakeDns, json, makeDeps } from './helpers.ts'
import type { Route } from './helpers.ts'

before(installFakeDns)

const PLAYERS: Record<string, string> = {
  SYNTHMAN001: 'youtube/player-manual.json',
  SYNTHAUTO01: 'youtube/player-auto.json',
  SYNTHPT0001: 'youtube/player-pt.json',
  SYNTHZH0001: 'youtube/player-zh.json',
  SYNTHNOCAP1: 'youtube/player-no-captions.json',
  SYNTHAGE001: 'youtube/player-age.json',
}
const CAPTIONS: Record<string, string> = {
  'SYNTHMAN001:en': 'youtube/caption-manual.json3',
  'SYNTHAUTO01:en': 'youtube/caption-auto.json3',
  'SYNTHPT0001:pt': 'youtube/caption-pt.json3',
  'SYNTHZH0001:zh-Hans': 'youtube/caption-zh.json3',
}

function ytRoutes(o: { players?: Record<string, any>; captions?: (v: string, lang: string) => Response | null } = {}): Route[] {
  return [
    { method: 'POST', host: 'www.youtube.com', path: '/youtubei/v1/player', reply: (_u, init) => {
      const b = JSON.parse(String(init.body))
      const id = b.videoId, client = b.context.client.clientName
      if (client === 'WEB') return id === 'SYNTHMAN001' ? json(fxJson('youtube/player-web.json')) : json({ playabilityStatus: { status: 'UNPLAYABLE' } })
      if (o.players && id in o.players) return json(o.players[id])
      return PLAYERS[id] ? json(fxJson(PLAYERS[id])) : json(fxJson('youtube/player-unavailable.json'))
    } },
    { method: 'GET', host: 'www.youtube.com', path: '/api/timedtext', reply: (u) => {
      const v = u.searchParams.get('v')!, lang = u.searchParams.get('lang')!
      assert.equal(u.searchParams.get('fmt'), 'json3'); assert.equal(u.searchParams.get('tlang'), null)
      const custom = o.captions?.(v, lang)
      if (custom) return custom
      const f = CAPTIONS[v + ':' + lang]
      return f ? new Response(fx(f), { headers: { 'content-type': 'application/json' } }) : new Response('', { status: 200 })
    } },
  ]
}
const yt = (id: string) => ({ kind: 'youtube' as const, url: 'https://www.youtube.com/watch?v=' + id, file: null })

test('[REQ-04.5] YouTube metadata: title, channel, duration, description and publish date', async () => {
  const f = fakeFetch(ytRoutes())
  const r = await readSource(yt('SYNTHMAN001'), makeDeps(f))
  assert.equal(r.title, 'Synthetic video title')
  assert.equal(r.author, 'Synthetic Channel')
  assert.equal(r.siteName, 'YouTube')
  assert.equal(r.durationS, 120)
  assert.match(r.text, /Synthetic description/)
  assert.equal(r.publishedAt, '2026-01-02T00:00:00.000Z')
  assert.match(r.thumbnailUrl ?? '', /^https:\/\/i\.ytimg\.com\//)
  assert.deepEqual(r.embed, { provider: 'youtube', id: 'SYNTHMAN001', url: 'https://www.youtube.com/watch?v=SYNTHMAN001' })
  assert.ok(f.calls.every((c) => new URL(c.url).hostname === 'www.youtube.com'), 'only the source site is contacted (NFR-18)')
})

test('[REQ-04.6] [REQ-04.21] manual captions in the video language come first, with timestamps', async () => {
  const r = await readSource(yt('SYNTHMAN001'), makeDeps(fakeFetch(ytRoutes())))
  assert.equal(r.transcriptOrigin, 'manual')
  assert.ok(r.segments!.length > 300)
  assert.deepEqual(r.segments![0], { startMs: 0, endMs: 900, text: 'synthetic manual caption 1' })
  for (let i = 1; i < r.segments!.length; i++) assert.ok(r.segments![i].startMs >= r.segments![i - 1].startMs)
})

test('[REQ-04.21] automatic captions in the original language when there is no manual track (auto-dubbed video)', async () => {
  const pr = fxJson(PLAYERS.SYNTHAUTO01)
  assert.equal(originalLanguage(pr), 'en')
  const c = captionCandidates(pr)
  assert.deepEqual([c[0].lang, c[0].origin], ['en', 'auto'])
  const r = await readSource(yt('SYNTHAUTO01'), makeDeps(fakeFetch(ytRoutes())))
  assert.equal(r.transcriptOrigin, 'auto')
  assert.match(r.segments![0].text, /^synthetic automatic caption/)
})

test('[REQ-04.21] captions in another language are used as-is when the video language has none (origin translated)', async () => {
  const pr = fxJson(PLAYERS.SYNTHMAN001)
  // pretend the spoken language is Portuguese (original audio track) while only the English manual track exists
  pr.captions.playerCaptionsTracklistRenderer.captionTracks = pr.captions.playerCaptionsTracklistRenderer.captionTracks.filter((t: any) => t.languageCode === 'en')
  pr.captions.playerCaptionsTracklistRenderer.audioTracks = [{ captionTrackIndices: [0] }]
  pr.streamingData = { adaptiveFormats: [{ itag: 140, mimeType: 'audio/mp4', audioTrack: { id: 'pt-BR.4', displayName: 'Portuguese original', audioIsDefault: true } }] }
  const r = await readSource(yt('SYNTHMAN001'), makeDeps(fakeFetch(ytRoutes({ players: { SYNTHMAN001: pr } }))))
  assert.equal(r.transcriptOrigin, 'translated')
  assert.ok(r.segments!.length > 300)
})

test('[REQ-04.21] when timedtext is rate-limited the same language is fetched with yt-dlp', async () => {
  fakeToolEnv({ FAKE_YTDLP_SUBS: join(FIX, CAPTIONS['SYNTHPT0001:pt']) })
  try {
    const f = fakeFetch(ytRoutes({ captions: () => new Response('<html>Sorry...</html>', { status: 429 }) }))
    const r = await readSource(yt('SYNTHPT0001'), makeDeps(f, { tools: { ytDlp: FAKE_YTDLP, ffmpeg: null } }))
    assert.equal(r.transcriptOrigin, 'auto')
    assert.match(r.segments![0].text, /legenda sintética/)
  } finally { fakeToolEnv({}) }
})

test('[REQ-04.7] video without captions is transcribed locally (yt-dlp audio -> Transcriber)', async () => {
  const tr = fakeTranscriber()
  const r = await readSource(yt('SYNTHNOCAP1'), makeDeps(fakeFetch(ytRoutes()), { tools: { ytDlp: FAKE_YTDLP, ffmpeg: '/usr/bin/true' }, transcriber: tr }))
  assert.equal(r.transcriptOrigin, 'local')
  assert.equal(tr.calls.length, 1)
  assert.match(tr.calls[0].path, /audio-.*\.wav$/)
  assert.deepEqual(r.segments!.map((s) => s.startMs), [0, 30000])
})

test('[REQ-04.16] no captions and no local transcription: transcript missing, metadata kept', async () => {
  const r = await readSource(yt('SYNTHNOCAP1'), makeDeps(fakeFetch(ytRoutes())))
  assert.equal(r.transcriptOrigin, 'missing')
  assert.equal(r.segments, null)
  assert.ok(r.title && r.title.length > 5)
  assert.equal(r.durationS, 86)
})

test('[REQ-04.16] local transcription is skipped for languages the transcriber does not support, and failures mark it missing', async () => {
  const noCaps = () => new Response('', { status: 200 })    // empty body = PO-token style failure
  const tr = fakeTranscriber({ languages: ['auto', 'zh', 'en'] })
  const r = await readSource(yt('SYNTHPT0001'), makeDeps(fakeFetch(ytRoutes({ captions: noCaps })), { tools: { ytDlp: FAKE_YTDLP, ffmpeg: '/usr/bin/true' }, transcriber: tr }))
  assert.equal(r.transcriptOrigin, 'missing')
  assert.equal(tr.calls.length, 0, 'Portuguese is not sent to a zh/en/ja/ko recognizer')
  const failing = fakeTranscriber({ fail: true })
  const r2 = await readSource(yt('SYNTHNOCAP1'), makeDeps(fakeFetch(ytRoutes()), { tools: { ytDlp: FAKE_YTDLP, ffmpeg: '/usr/bin/true' }, transcriber: failing }))
  assert.equal(r2.transcriptOrigin, 'missing')
  assert.equal(failing.calls.length, 1)
})

test('[REQ-04.11] unavailable video fails with not_found; age-restricted keeps metadata without transcript', async () => {
  await assert.rejects(readSource(yt('xxxxxxxxxxx'), makeDeps(fakeFetch(ytRoutes()))), (e: unknown) => e instanceof SnError && e.code === 'not_found')
  const r = await readSource(yt('SYNTHAGE001'), makeDeps(fakeFetch(ytRoutes())))
  assert.match(r.title ?? '', /Synthetic restricted video/)
  assert.equal(r.transcriptOrigin, 'missing')
})

test('[REQ-04.20] a YouTube video referenced by a post uses the platform captions', async () => {
  const r = await transcribeMedia('https://youtu.be/SYNTHZH0001', makeDeps(fakeFetch(ytRoutes())))
  assert.equal(r.origin, 'manual')
  assert.match(r.segments[0].text, /^合成字幕/)
})

void writeFileSync