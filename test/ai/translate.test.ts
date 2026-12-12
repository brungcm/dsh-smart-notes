import test from 'node:test'
import assert from 'node:assert/strict'
import { translateSummary, translateTips } from '../../src/host/ai/translate.ts'

const log = { info() {}, warn() {}, error() {} }
const ctx = { model: null, signal: new AbortController().signal, log }
function llm(reply: unknown) { return { available: () => true, call: async () => ({ text: JSON.stringify(reply), usage: { inputTokens: 1, outputTokens: 1 }, route: { provider: 'x', model: 'm' }, truncated: false }), catalog: async () => ({ dshDefault: null, groups: [] }), resolve: (x: unknown) => x, supportsImages: async () => false, contextWindow: async () => null } }

test('[REQ-02.3] translation preserves original summary and IDs', async () => {
  const original = { version: 1, lang: 'en', length: 'short', framework: 'outline', chosenByAuto: false, executive: 'Original', body: { kind: 'outline', items: [] }, objective: null, visuals: [], keywords: [], entities: [], model: { provider: 'x', model: 'm' }, usage: { inputTokens: 1, outputTokens: 1 }, createdAt: '2020-01-01' }
  const translated = { version: 1, lang: 'pt-BR', length: 'short', framework: 'outline', chosenByAuto: false, executive: 'Original traduzido', body: { kind: 'outline', items: [] }, objective: null, visuals: [], keywords: [], entities: [] }
  const out = await translateSummary(original as any, 'pt-BR', llm(translated) as any, ctx)
  assert.equal(out.executive, 'Original traduzido'); assert.equal(original.executive, 'Original'); assert.equal(out.lang, 'pt-BR')
})

test('[REQ-02.3] translation caps tips and preserves metadata', async () => {
  const tip = { id: 't1', noteId: 'n1', noteTitle: 'N', projectId: 'p', projectName: 'P', projectPath: '/p', score: 90, why: 'Why', how: 'How', createdAt: '2020-01-01', readAt: null, verdict: null }
  const out = await translateTips([tip as any], 'fr', llm([{ ...tip, why: 'Pourquoi', how: 'Comment' }]) as any, ctx)
  assert.equal(out[0].id, 't1'); assert.equal(out[0].projectPath, '/p'); assert.equal(out[0].why, 'Pourquoi'); assert.equal(tip.why, 'Why')
  await assert.rejects(() => translateTips(Array.from({ length: 21 }, (_, i) => ({ ...tip, id: String(i) })) as any, 'fr', llm([]) as any, ctx), /too many/)
})
