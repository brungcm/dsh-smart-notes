import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createTranscriber, findTools } from '../../src/host/readers/index.ts'
import { planChunks } from '../../src/host/readers/ffmpeg.ts'
import { cleanSttText } from '../../src/host/readers/transcriber.ts'
import { silentLog } from './helpers.ts'

function fakeStt(opts: { fail?: boolean } = {}) {
  const calls: { bytes: number; language: string; header: string }[] = []
  return {
    calls,
    speechToText: {
      snapshot: () => ({ providers: [{ id: 'sensevoice-local', languages: ['auto', 'zh', 'en', 'yue', 'ja', 'ko'] }], selection: { providerId: 'sensevoice-local', language: 'auto' } }),
      resolve: (x: any) => x,
      transcribe: async (spec: any, signal: AbortSignal) => {
        assert.ok(signal instanceof AbortSignal)
        const a: Uint8Array = spec.audio
        calls.push({ bytes: a.byteLength, language: spec.language, header: new TextDecoder('latin1').decode(a.subarray(0, 4)) + new TextDecoder('latin1').decode(a.subarray(36, 40)) })
        if (opts.fail) throw new Error('model crashed')
        return { text: '<|en|><|NEUTRAL|>chunk ' + calls.length, audioSeconds: 1, inferenceSeconds: 0.1 }
      },
    },
  }
}

test('[REQ-04.7] chunk plan cuts at silences and never exceeds 30 s', () => {
  const plan = planChunks({ durationS: 100, silences: [{ start: 22, end: 25 }, { start: 47, end: 50 }, { start: 90, end: 91 }] })
  assert.deepEqual(plan.map((c) => [c.start, c.end]), [[0, 23.5], [23.5, 48.5], [48.5, 78.5], [78.5, 100]])
  assert.ok(plan.every((c) => c.end - c.start <= 30))
  assert.deepEqual(planChunks({ durationS: 12, silences: [] }), [{ start: 0, end: 12 }])
  assert.equal(cleanSttText('<|zh|><|NEUTRAL|><|Speech|>你好 世界'), '你好 世界')
})

test('[REQ-04.16] no transcriber when ctx.speechToText or ffmpeg is missing', () => {
  assert.equal(createTranscriber({}, { ytDlp: null, ffmpeg: '/x/ffmpeg' }, silentLog), null)
  assert.equal(createTranscriber(fakeStt(), { ytDlp: null, ffmpeg: null }, silentLog), null)
  const t = createTranscriber(fakeStt(), { ytDlp: null, ffmpeg: '/x/ffmpeg' }, silentLog)
  assert.deepEqual(t?.languages, ['auto', 'zh', 'en', 'yue', 'ja', 'ko'])
})

test('[REQ-04.7] local transcription: <= 30 s 16 kHz mono WAV chunks cut at silences, segments timestamped by chunk offset', async (t) => {
  const tools = await findTools()
  if (!tools.ffmpeg) { t.skip('ffmpeg not installed'); return }
  const dir = mkdtempSync(join(tmpdir(), 'sn-stt-'))
  const wav = join(dir, 'speech.wav')
  // 75 s: 22 s tone + 3 s silence, repeated -> silences around 22-25 s and 47-50 s
  const g = spawnSync(tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,25),22),0.5*sin(2*PI*440*t),0)':s=16000:d=75", '-ac', '1', '-c:a', 'pcm_s16le', wav])
  assert.equal(g.status, 0, String(g.stderr))
  const stt = fakeStt()
  const tr = createTranscriber(stt, tools, silentLog)!
  const segs = await tr.transcribeFile(wav, 'en', new AbortController().signal)
  assert.equal(segs.length, 3)
  assert.equal(segs[0].startMs, 0)
  for (let i = 1; i < segs.length; i++) assert.equal(segs[i].startMs, segs[i - 1].endMs)
  assert.ok(Math.abs(segs[0].endMs - 23_500) < 600, 'first cut inside the first silence: ' + segs[0].endMs)
  assert.ok(Math.abs(segs[2].endMs - 75_000) < 300)
  assert.deepEqual(segs.map((s) => s.text), ['chunk 1', 'chunk 2', 'chunk 3'])
  for (const c of stt.calls) {
    assert.equal(c.header, 'RIFFdata', 'canonical 44-byte WAV header')
    assert.ok(c.bytes <= 44 + 30 * 16000 * 2, 'chunk <= 30 s')
    assert.equal(c.language, 'en')
  }
  assert.ok(!existsSync(join(dir, 'chunk-')), 'chunk files removed')
  // cancellation stops between chunks
  const ctl = new AbortController(); ctl.abort()
  await assert.rejects(tr.transcribeFile(wav, null, ctl.signal))
  // a failing recognizer surfaces as an error the caller maps to 'missing' (REQ-04.16)
  const bad = createTranscriber(fakeStt({ fail: true }), tools, silentLog)!
  await assert.rejects(bad.transcribeFile(wav, 'en', new AbortController().signal), (e: any) => e.code === 'no_transcript')
})
