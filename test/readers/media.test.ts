import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { SnError } from '../../src/host/contracts.ts'
import { downloadMedia, transcribeMedia } from '../../src/host/readers/index.ts'
import { bytes, fakeFetch, fakeToolEnv, fakeTranscriber, FAKE_FFMPEG, FAKE_YTDLP, fxBytes, html, installFakeDns, makeDeps } from './helpers.ts'

before(installFakeDns)
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, ...new Array(500).fill(7)])
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, ...new Array(300).fill(1)])
const code = async (p: Promise<unknown>) => { try { await p; return 'resolved' } catch (e) { return e instanceof SnError ? e.code : String(e) } }

test('[REQ-04.17] post images are downloaded with type checks and named by content hash', async () => {
  const f = fakeFetch([
    { host: 'pbs.twimg.com', reply: () => bytes(JPEG, 'image/jpeg') },
    { host: 'video.twimg.com', reply: () => bytes(MP4, 'video/mp4') },
    { host: 'scontent-fra5-1.cdninstagram.com', reply: (_u, init) => { assert.doesNotMatch(String((init.headers as any)['user-agent']), /Chrome/); return bytes(fxBytes('files/image.png'), 'application/octet-stream') } },
  ])
  const dir = mkdtempSync(join(tmpdir(), 'sn-media-'))
  const d = makeDeps(f)
  const img = await downloadMedia('https://pbs.twimg.com/media/X?format=jpg&name=orig', dir, 20 * 1024 * 1024, d)
  assert.equal(img.mime, 'image/jpeg'); assert.equal(img.size, JPEG.length)
  assert.equal(img.path, join(dir, createHash('sha256').update(JPEG).digest('hex') + '.jpg'))
  assert.deepEqual(new Uint8Array(readFileSync(img.path)), JPEG)
  const vid = await downloadMedia('https://video.twimg.com/ext_tw_video/1/pu/vid/1280x720/a.mp4', dir, 50 * 1024 * 1024, d)
  assert.equal(vid.mime, 'video/mp4')
  const png = await downloadMedia('https://scontent-fra5-1.cdninstagram.com/v/t51/x.jpg', dir, 1024, d)
  assert.equal(png.mime, 'image/png', 'real type from magic bytes, not from the header')
})

test('[REQ-04.17] HTML, SVG, oversized and private-address media are refused and leave no file', async () => {
  const f = fakeFetch([
    { host: 'cdn.example', path: '/login', reply: () => html('<html>login</html>') },
    { host: 'cdn.example', path: '/svg', reply: () => bytes(new TextEncoder().encode('<svg/>'), 'image/svg+xml') },
    { host: 'cdn.example', path: '/fake.jpg', reply: () => bytes(new TextEncoder().encode('not really an image'), 'image/jpeg') },
    { host: 'cdn.example', path: '/big.jpg', reply: () => bytes(JPEG, 'image/jpeg') },
  ])
  const dir = mkdtempSync(join(tmpdir(), 'sn-media-'))
  const d = makeDeps(f)
  assert.equal(await code(downloadMedia('https://cdn.example/login', dir, 1e6, d)), 'unsupported')
  assert.equal(await code(downloadMedia('https://cdn.example/svg', dir, 1e6, d)), 'unsupported')
  assert.equal(await code(downloadMedia('https://cdn.example/fake.jpg', dir, 1e6, d)), 'unsupported')
  assert.equal(await code(downloadMedia('https://cdn.example/big.jpg', dir, 100, d)), 'too_large')
  assert.equal(await code(downloadMedia('http://169.254.169.254/latest', dir, 1e6, d)), 'forbidden')
  assert.deepEqual(readdirSync(dir), [])
})

test('[REQ-04.20] a post video (direct mp4) is transcribed locally through ffmpeg + Transcriber', async () => {
  const tr = fakeTranscriber()
  const log = join(mkdtempSync(join(tmpdir(), 'sn-log-')), 'tools.log')
  fakeToolEnv({ FAKE_TOOL_LOG: log })
  try {
    const r = await transcribeMedia('https://video.twimg.com/amplify_video/1/vid/avc1/1280x1010/a.mp4', makeDeps(fakeFetch([]), { tools: { ytDlp: null, ffmpeg: FAKE_FFMPEG }, transcriber: tr }))
    assert.equal(r.origin, 'local')
    assert.equal(r.segments.length, 2)
    assert.equal(tr.calls[0].lang, null, 'language unknown for posts -> auto')
    const call = JSON.parse(readFileSync(log, 'utf8').trim().split('\n')[0])
    assert.deepEqual(call.slice(-14, -1), ['-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-fflags', '+bitexact', '-map_metadata', '-1', '-f', 'wav'])
  } finally { fakeToolEnv({}) }
})

test('[REQ-04.20] a post page (reel) is transcribed via yt-dlp audio', async () => {
  const tr = fakeTranscriber()
  const r = await transcribeMedia('https://www.instagram.com/reel/Chunk8-jurw/', makeDeps(fakeFetch([]), { tools: { ytDlp: FAKE_YTDLP, ffmpeg: FAKE_FFMPEG }, transcriber: tr }))
  assert.equal(r.origin, 'local')
  assert.match(tr.calls[0].path, /audio-.*\.wav$/)
})

test('[REQ-04.16] post video transcript is missing when there is no audio, no transcriber, or transcription fails', async () => {
  const url = 'https://video.twimg.com/tweet_video/GIF.mp4'
  fakeToolEnv({ FAKE_FFMPEG_NOAUDIO: '1' })
  try {
    const tr = fakeTranscriber()
    assert.deepEqual(await transcribeMedia(url, makeDeps(fakeFetch([]), { tools: { ytDlp: null, ffmpeg: FAKE_FFMPEG }, transcriber: tr })), { segments: [], origin: 'missing' })
    assert.equal(tr.calls.length, 0)
  } finally { fakeToolEnv({}) }
  assert.deepEqual(await transcribeMedia(url, makeDeps(fakeFetch([]), { tools: { ytDlp: null, ffmpeg: FAKE_FFMPEG }, transcriber: null })), { segments: [], origin: 'missing' })
  assert.deepEqual(await transcribeMedia(url, makeDeps(fakeFetch([]), { tools: { ytDlp: null, ffmpeg: FAKE_FFMPEG }, transcriber: fakeTranscriber({ fail: true }) })), { segments: [], origin: 'missing' })
  assert.deepEqual(await transcribeMedia('https://video.private.test/a.mp4', makeDeps(fakeFetch([]), { tools: { ytDlp: null, ffmpeg: FAKE_FFMPEG }, transcriber: fakeTranscriber() })), { segments: [], origin: 'missing' }, 'private host never reaches ffmpeg')
  void existsSync
})
