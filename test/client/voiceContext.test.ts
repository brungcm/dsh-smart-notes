import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Note, NoteContent } from '../../src/shared/types.ts'
import { voiceContext } from '../../src/client/logic/voiceContext.ts'

const note = { title: 'Teste', body: 'anotação', summary: { executive: 'resumo' }, sources: [{ id: 'a', media: [] }] } as unknown as Note
const source: NoteContent = { sourceId: 'a', extract: { sourceId: 'a', text: 'artigo', pages: [{page: 1, text: 'final', noText: false}], segments: null, truncated: false } }

test('[REQ-01.1][REQ-02.2][NFR-01] contexto contém somente a nota atual e a fonte inteira', () => {
  const data = voiceContext(note, [source, { sourceId: 'b', extract: { ...source.extract!, text: 'outra nota' } }], 'pt-BR')
  for (const word of ['Teste','anotação','artigo','final','resumo','pt-BR']) assert.ok(data.includes(word))
  assert.ok(!data.includes('outra nota'))
})
test('[REQ-01.1] entrega todo o texto salvo de fonte pronta mesmo com ressalva da importação', () => {
  const ready = { ...note, sources: note.sources.map(s => ({ ...s, status: 'ready' as const })) }
  const extract = { ...source.extract!, truncated: true }
  const [sent] = JSON.parse(voiceContext(ready, [{ ...source, extract }], 'pt-BR')).sources
  assert.equal(sent.text, extract.text)
  assert.deepEqual(sent.pages, extract.pages)
  assert.equal(sent.truncated, true)
  for (const invalid of [{ ...extract, sourceId: 'b' }, { ...extract, text: ' ', pages: null }]) {
    assert.throws(() => voiceContext(ready, [{ ...source, extract: invalid }], 'pt-BR'))
  }
})
test('[REQ-01.3] impede chamada sem a fonte completa', () => {
  for (const items of [[], [{ ...source, extract: { ...source.extract!, truncated: true } }]]) {
    assert.throws(() => voiceContext(note, items, 'pt-BR'))
  }
})
