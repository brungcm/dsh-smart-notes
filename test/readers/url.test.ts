import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyUrl } from '../../src/host/readers/index.ts'

test('[REQ-03.1] URLs are classified as YouTube, X, Instagram, article or web page', () => {
  const cases: [string, string, string | null][] = [
    ['https://www.youtube.com/watch?v=Kx6txsLiUT4', 'youtube', 'Kx6txsLiUT4'],
    ['https://youtu.be/Ln64NESfgzg?t=30', 'youtube', 'Ln64NESfgzg'],
    ['https://m.youtube.com/shorts/GE0pFiFJTKo', 'youtube', 'GE0pFiFJTKo'],
    ['https://www.youtube.com/live/7xTGNNLPyMI', 'youtube', '7xTGNNLPyMI'],
    ['https://x.com/karpathy/status/1823418177197646104', 'x', '1823418177197646104'],
    ['https://twitter.com/jack/status/20', 'x', '20'],
    ['https://x.com/i/web/status/1872362712958906460', 'x', '1872362712958906460'],
    ['https://www.instagram.com/p/BoHk1haB5tM/', 'instagram', 'BoHk1haB5tM'],
    ['https://www.instagram.com/reel/Chunk8-jurw/', 'instagram', 'Chunk8-jurw'],
    ['https://www.instagram.com/instagram/p/BtOvDOfhvRr/', 'instagram', 'BtOvDOfhvRr'],
    ['https://karpathy.medium.com/software-2-0-a64152b37c35', 'article', null],
    ['https://www.oneusefulthing.org/p/the-organizational-ai-gap', 'article', null],
    ['https://dev.to/maame-codes/some-post-58n1', 'article', null],
    ['https://github.blog/ai-and-ml/generative-ai/spec-driven-development/', 'article', null],
    ['https://arstechnica.com/security/2026/12/critical-windows-vulnerability/', 'article', null],
    ['https://example.org/about', 'web', null],
  ]
  for (const [u, kind, id] of cases) {
    const c = classifyUrl(u)
    assert.ok(c, u)
    assert.equal(c!.kind, kind, u)
    assert.equal(c!.embed?.id ?? null, id, u)
  }
})

test('[REQ-03.6] text that is not a valid http(s) URL is not a source', () => {
  for (const s of ['hello world', 'www.example.com', 'ftp://example.com/file', 'javascript:alert(1)', 'http://', 'https://exa mple.com', 'mailto:a@b.c', 'https://nodot/'])
    assert.equal(classifyUrl(s), null, s)
})
