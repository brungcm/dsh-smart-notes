#!/usr/bin/env node
// Fake yt-dlp for tests: writes fixtures instead of downloading. Controlled by env vars (see helpers.ts).
import { appendFileSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs'
const args = process.argv.slice(2)
if (process.env.FAKE_TOOL_LOG) appendFileSync(process.env.FAKE_TOOL_LOG, JSON.stringify(['yt-dlp', ...args]) + '\n')
const val = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null }
const out = val('-o')
if (process.env.FAKE_YTDLP_FAIL) { process.stderr.write('ERROR: ' + process.env.FAKE_YTDLP_FAIL + '\n'); process.exit(1) }
if (args.includes('-J')) { process.stdout.write(process.env.FAKE_YTDLP_JSON ? readFileSync(process.env.FAKE_YTDLP_JSON, 'utf8') : '{}'); process.exit(0) }
if (args.includes('-g')) { process.stdout.write((process.env.FAKE_YTDLP_URL || 'https://scontent-fra5-1.cdninstagram.com/o1/v/t2/f2/m86/reel.mp4') + '\n'); process.exit(0) }
if (args.includes('--write-subs') || args.includes('--write-auto-subs')) {
  if (!process.env.FAKE_YTDLP_SUBS) { process.stderr.write('WARNING: no subtitles\n'); process.exit(0) }
  const lang = val('--sub-langs').split(',').pop()
  copyFileSync(process.env.FAKE_YTDLP_SUBS, out.replace('%(ext)s', lang + '.json3'))
  process.exit(0)
}
if (args.includes('-x')) {
  const n = 16000 // 1 s of silence, 16 kHz mono PCM16
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  writeFileSync(out.replace('%(ext)s', 'wav'), b)
  process.exit(0)
}
process.stderr.write('fake yt-dlp: unknown invocation\n'); process.exit(2)
