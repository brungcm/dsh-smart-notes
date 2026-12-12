// Manual real-network check of the readers (NOT run by npm test). Usage:
//   PATH=~/.nvm/versions/node/v24.22.2/bin:$PATH node test/real/readers-live.mjs [url ...]
// Prints one line per source: kind, title, author, date, text size, transcript origin, media.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSource, findTools, classifyUrl, downloadMedia } from '../../src/host/readers/index.ts'

const URLS = process.argv.slice(2).length ? process.argv.slice(2) : [
  'https://www.youtube.com/watch?v=Kx6txsLiUT4',              // manual captions
  'https://www.youtube.com/watch?v=Ln64NESfgzg',              // auto captions + auto-dub tracks
  'https://www.youtube.com/watch?v=wxD8MaD0xXk',              // Portuguese auto captions
  'https://www.youtube.com/watch?v=HJ2jSSgdlTc',              // no captions (local STT needs ctx.speechToText -> missing here)
  'https://x.com/perrypumas/status/894001459754180609',        // 4 photos
  'https://x.com/karpathy/status/1823418177197646104',         // long post + 3 images
  'https://x.com/rjwittams/status/2130394749550924055',        // video + quote
  'https://www.instagram.com/p/BoHk1haB5tM/',                  // image carousel
  'https://www.instagram.com/reel/Chunk8-jurw/',               // reel (yt-dlp resolves the mp4)
  'https://karpathy.medium.com/software-2-0-a64152b37c35',     // Medium free
  'https://dev.to/maame-codes/be-honest-how-much-of-your-code-did-ai-write-in-2026-i-asked-a-room-full-of-developers-first-58n1',
]
const tools = await findTools()
console.log('tools', tools)
const log = { info() {}, warn: (m, d) => console.log('  warn:', m, d ?? ''), error: (m, d) => console.log('  error:', m, d ?? '') }
for (const url of URLS) {
  const c = classifyUrl(url)
  const tmpDir = mkdtempSync(join(tmpdir(), 'sn-live-'))
  const t0 = Date.now()
  try {
    const r = await readSource({ kind: c?.kind ?? 'web', url, file: null }, { fetch, signal: new AbortController().signal, tmpDir, tools, transcriber: null, log })
    console.log(JSON.stringify({ kind: c?.kind, ms: Date.now() - t0, title: r.title?.slice(0, 60), author: r.author, date: r.publishedAt, chars: r.text.length,
      origin: r.transcriptOrigin, segments: r.segments?.length ?? 0, media: r.media.map((m) => m.kind[0]).join(''), truncated: r.truncated }))
    if (r.media[0]?.kind === 'image') {
      const d = await downloadMedia(r.media[0].url, tmpDir, 20 * 1024 * 1024, { fetch, signal: new AbortController().signal, tmpDir, tools, transcriber: null, log })
      console.log('   first image saved:', d.mime, d.size, 'bytes')
    }
  } catch (e) { console.log(JSON.stringify({ kind: c?.kind, url, ms: Date.now() - t0, error: e.code ?? 'internal', message: String(e.message).slice(0, 160) })) }
}
