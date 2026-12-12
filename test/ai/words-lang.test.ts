import test from 'node:test'
import assert from 'node:assert/strict'
import { countWords } from '../../src/shared/words.ts'
import { detectLang, iso3ToBcp47 } from '../../src/shared/lang.ts'
import { summaryBodyText, summaryText } from '../../src/shared/summary-text.ts'
import type { Summary } from '../../src/shared/types.ts'

test('[REQ-06.4] countWords counts spaced words and ignores punctuation-only tokens', () => {
  assert.equal(countWords('Hello, world — this is   a test.'), 6)
  assert.equal(countWords(''), 0)
  assert.equal(countWords(null), 0)
})
test('[REQ-06.4] countWords counts CJK at 1.5 characters per word', () => {
  assert.equal(countWords('这是一个测试句子'), Math.round(8 / 1.5))
  assert.equal(countWords('これは日本語の文章です。'), Math.round(11 / 1.5))
  assert.equal(countWords('AI 代理 reads specs'), Math.round(3 + 2 / 1.5))
  assert.equal(countWords('한국어 문장 입니다'), 3) // Hangul uses spaces
})
test('[REQ-08.4] detectLang maps ISO 639-3 to BCP 47 and needs 20 characters', () => {
  assert.equal(detectLang('Este é um texto em português para testar a detecção de idioma do plugin.'), 'pt')
  assert.equal(detectLang('This is an English sentence written to test the language detector.'), 'en')
  assert.equal(detectLang('这是一个用于测试语言检测的中文句子，内容足够长，可以识别。'), 'zh')
  assert.equal(detectLang('これは言語検出をテストするための日本語の文章です。'), 'ja')
  assert.equal(detectLang('هذه جملة باللغة العربية لاختبار اكتشاف اللغة في الملحق.'), 'ar')
  assert.equal(detectLang('too short'), null)
  assert.equal(iso3ToBcp47('cmn'), 'zh'); assert.equal(iso3ToBcp47('por'), 'pt'); assert.equal(iso3ToBcp47('xyz'), 'xyz')
})
test('[REQ-02.7] summaryBodyText and summaryText return the plain text of every framework', () => {
  assert.equal(summaryBodyText({ kind: 'cornell', rows: [{ cue: 'Q?', notes: [{ text: 'A', cites: [] }] }], summary: 'S' }), 'Q?\nA\nS')
  assert.equal(summaryBodyText({ kind: 'outline', items: [{ text: 'a', cites: [], children: [{ text: 'b', cites: [], children: [] }] }] }), 'a\nb')
  assert.equal(summaryBodyText({ kind: 'mindmap', center: 'c', branches: [{ label: 'b', cites: [], children: [{ label: 'd', cites: [] }] }] }), 'c\nb\nd')
  assert.equal(summaryBodyText({ kind: 'charting', columns: ['Item', 'X'], rows: [{ label: 'r', cells: ['1'], cites: [] }] }), 'Item X\nr 1')
  assert.equal(summaryBodyText({ kind: 'zettelkasten', cards: [{ id: 'z1', title: 't', text: 'x', cites: [], links: [] }] }), 't\nx')
  const s = { executive: 'E', body: { kind: 'sentence', lines: [{ text: 'L', cites: [] }] }, objective: { relevant: true, points: [{ text: 'O', cites: [] }], note: 'N' },
    visuals: [{ kind: 'chart', title: 'T', chartType: 'bar', labels: ['a'], datasets: [], unit: null, cites: [] }], keywords: ['k'], entities: ['e'] } as unknown as Summary
  assert.equal(summaryText(s), 'E\nL\nN\nO\nT\na\nk\ne')
})
