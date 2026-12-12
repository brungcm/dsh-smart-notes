import test from 'node:test'
import assert from 'node:assert/strict'
import { createLlmClient, createLlmClientWith } from '../../src/host/ai/llm.ts'
import { SnError } from '../../src/host/contracts.ts'
import type { LlmHooks } from '../../src/host/contracts.ts'
import { quietLog } from './helpers.ts'

type Chunk = Record<string, unknown>
interface FakeOpts { attempts?: Chunk[][]; throwOn?: number[]; models?: Record<string, any[]>; policy?: any; noAttachments?: boolean; efforts?: string[] }

function fakeCtx(o: FakeOpts = {}) {
  const prepared: any[] = []; const streamed: any[] = []; const saved: any[] = []; const handlers: Record<string, () => void> = {}
  let attempt = 0
  const models = o.models ?? {
    claude: [{ provider: 'claude', id: 'opus', name: 'Opus', inputModalities: ['text', 'image'] }, { provider: 'claude', id: 'haiku', name: 'Haiku', inputModalities: ['text'] }],
    codex: [{ provider: 'codex', id: 'gpt', name: 'GPT' }],
    empty: [],
  }
  const ctx: any = {
    on: (ev: string, cb: () => void) => { handlers[ev] = cb },
    agentDefaultModel: { currentSelection: () => ({ provider: 'claude', model: 'opus', reasoningEffort: 'high' }) },
    attachments: o.noAttachments ? undefined : { saveImage: async (x: any) => { saved.push(x); return { id: 'att' + saved.length, mediaType: x.mediaType } } },
    llm: {
      listProviders: () => [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'Codex' }, { id: 'empty', name: 'Empty' }],
      listModels: async (p: string) => models[p] ?? [],
      resolveModelInfo: async (_p: string, m: string) => ({ context: { contextWindow: m === 'opus' ? 200000 : 128000 } }),
      providerRetryPolicy: () => o.policy ?? { mode: 'normal', maxRetries: 2, retryableCodes: ['RATE_LIMIT', 'SERVER'], initialDelayMs: 10, maxDelayMs: 100, jitterRatio: 0.1 },
      prepareCall: async (config: any, signal: AbortSignal, configure?: any) => {
        const n = attempt++
        if (o.throwOn?.includes(n)) { const e: any = new Error('boom'); e.code = 'NO_ADAPTER'; throw e }
        const modelInfo = { reasoning: { efforts: (o.efforts ?? ['low', 'medium', 'high']).map((id) => ({ id })) } }
        const controls = configure ? configure({ maxTokens: config.maxTokens }, modelInfo) : config
        const cfg = { ...controls, provider: config.provider, model: config.model }
        prepared.push({ config: cfg, signal })
        const chunks = (o.attempts ?? [[{ type: 'text-delta', text: 'hi' }, { type: 'usage', usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 5 } }, { type: 'finish', reason: { kind: 'stop' } }]])
        const list = chunks[Math.min(n, chunks.length - 1)]
        return {
          config: cfg,
          stream: (req: any) => { streamed.push(req); return (async function* () { for (const c of list) { if (req.signal.aborted) { yield { type: 'finish', reason: { kind: 'aborted', failure: { code: 'UNKNOWN', message: 'x' } } }; return } yield c } })() },
        }
      },
    },
  }
  return { ctx, prepared, streamed, saved, handlers }
}

function hooks(over: Partial<LlmHooks> = {}) {
  const usage: any[] = []; let before = 0
  const h: LlmHooks = { beforeCall: () => { before++ }, onUsage: (t, m, p) => usage.push({ t, m, p }), defaultModel: () => null, ...over }
  return { h, usage, get before() { return before } }
}
const base = { system: 'sys', text: 'hello', maxTokens: 500, timeoutMs: 5000, purpose: 'summary' as const }
const noSleep = { sleep: async () => {}, random: () => 0.5 }

test('[REQ-06.10] call uses the note model through prepareCall and returns text, usage and route', async () => {
  const f = fakeCtx(); const hk = hooks()
  const c = createLlmClient(f.ctx, hk.h, quietLog)
  const r = await c.call({ ...base, model: { provider: 'codex', model: 'gpt' } })
  assert.equal(r.text, 'hi'); assert.equal(r.truncated, false)
  assert.deepEqual(r.route, { provider: 'codex', model: 'gpt' })
  assert.equal(f.prepared[0].config.provider, 'codex'); assert.equal(f.prepared[0].config.maxTokens, 500)
  assert.deepEqual(r.usage, { inputTokens: 15, outputTokens: 2 })
  assert.deepEqual(hk.usage, [{ t: 17, m: { provider: 'codex', model: 'gpt' }, p: 'summary' }])
  assert.equal(hk.before, 1)
})

test('[NFR-15] the stream request carries system and messages only, never tools', async () => {
  const f = fakeCtx()
  const c = createLlmClient(f.ctx, hooks().h, quietLog)
  await c.call({ ...base, model: null })
  const req = f.streamed[0]
  assert.equal('tools' in req, false)
  assert.equal(req.system, 'sys')
  assert.deepEqual(req.messages, [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }])
})

test('[NFR-15] a tool-call chunk fails the call with llm_failed', async () => {
  const f = fakeCtx({ attempts: [[{ type: 'tool-call-delta', id: 't', name: 'x' }, { type: 'finish', reason: { kind: 'tool-calls' } }]] })
  const c = createLlmClient(f.ctx, hooks().h, quietLog)
  await assert.rejects(c.call({ ...base, model: null }), (e: any) => e instanceof SnError && e.code === 'llm_failed')
})

test('[REQ-12.1] resolve: listed note model, else settings default, else DSH default', async () => {
  const f = fakeCtx()
  const c = createLlmClient(f.ctx, hooks({ defaultModel: () => ({ provider: 'codex', model: 'gpt' }) }).h, quietLog)
  await c.catalog()
  assert.deepEqual(c.resolve({ provider: 'claude', model: 'haiku' }), { provider: 'claude', model: 'haiku' })
  assert.deepEqual(c.resolve({ provider: 'claude', model: 'gone' }), { provider: 'codex', model: 'gpt' })
  const c2 = createLlmClient(f.ctx, hooks({ defaultModel: () => ({ provider: 'x', model: 'y' }) }).h, quietLog)
  await c2.catalog()
  assert.deepEqual(c2.resolve(null), { provider: 'claude', model: 'opus' })
})

test('[REQ-03.15] catalog lists providers with models and vision flags', async () => {
  const f = fakeCtx()
  const cat = await createLlmClient(f.ctx, hooks().h, quietLog).catalog()
  assert.deepEqual(cat.dshDefault, { provider: 'claude', model: 'opus' })
  assert.deepEqual(cat.groups.map((g) => g.id), ['claude', 'codex'])
  assert.deepEqual(cat.groups[0].models.map((m) => m.vision), [true, false])
  assert.equal(cat.groups[1].models[0].vision, 'unknown')
  f.handlers['llm/models-updated']?.() // invalidation hook is registered
})

test('[REQ-04.19] supportsImages follows inputModalities and needs the attachment store', async () => {
  const f = fakeCtx(); const c = createLlmClient(f.ctx, hooks().h, quietLog)
  assert.equal(await c.supportsImages({ provider: 'claude', model: 'opus' }), true)
  assert.equal(await c.supportsImages({ provider: 'claude', model: 'haiku' }), false)
  assert.equal(await c.supportsImages({ provider: 'codex', model: 'gpt' }), false) // unknown = no
  const g = fakeCtx({ noAttachments: true })
  assert.equal(await createLlmClient(g.ctx, hooks().h, quietLog).supportsImages({ provider: 'claude', model: 'opus' }), false)
})

test('[REQ-04.18] images are saved in the attachment store and sent as image blocks', async () => {
  const f = fakeCtx(); const c = createLlmClient(f.ctx, hooks().h, quietLog)
  await c.call({ ...base, model: null, purpose: 'vision', images: [{ bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', name: 'a.png' }] })
  assert.equal(f.saved[0].mediaType, 'image/png'); assert.equal(f.saved[0].name, 'a.png')
  assert.deepEqual(f.streamed[0].messages[0].content[0], { type: 'image', attachment: { id: 'att1', mediaType: 'image/png' } })
  assert.equal(f.prepared[0].config.reasoningEffort, 'low')
})

test('contextWindow comes from resolveModelInfo', async () => {
  const c = createLlmClient(fakeCtx().ctx, hooks().h, quietLog)
  assert.equal(await c.contextWindow(null), 200000)
  assert.equal(await c.contextWindow({ provider: 'codex', model: 'gpt' }), 128000)
})

test('finish max-tokens marks the result truncated', async () => {
  const f = fakeCtx({ attempts: [[{ type: 'text-delta', text: '{"a":' }, { type: 'finish', reason: { kind: 'max-tokens' } }]] })
  const r = await createLlmClient(f.ctx, hooks().h, quietLog).call({ ...base, model: null })
  assert.equal(r.truncated, true)
})

test('retryable provider failures are retried with the provider retry policy', async () => {
  const err = (code: string) => [{ type: 'usage', usage: { inputTokens: 1, outputTokens: 0 } }, { type: 'finish', reason: { kind: 'error', failure: { code, message: 'x' } } }]
  const ok = [{ type: 'text-delta', text: 'ok' }, { type: 'finish', reason: { kind: 'stop' } }]
  const f = fakeCtx({ attempts: [err('RATE_LIMIT'), err('SERVER'), ok] })
  const waits: number[] = []
  const hk = hooks()
  const c = createLlmClientWith(f.ctx, hk.h, quietLog, { sleep: async (ms) => { waits.push(ms) }, random: () => 0.5 })
  const r = await c.call({ ...base, model: null })
  assert.equal(r.text, 'ok'); assert.deepEqual(waits, [10, 20]); assert.equal(hk.before, 3); assert.equal(hk.usage.length, 2)
  const g = fakeCtx({ attempts: [err('AUTH')] })
  await assert.rejects(createLlmClientWith(g.ctx, hooks().h, quietLog, noSleep).call({ ...base, model: null }), (e: any) => e.code === 'llm_failed')
  const h = fakeCtx({ attempts: [err('SERVER')] })
  const hc = createLlmClientWith(h.ctx, hooks().h, quietLog, noSleep)
  await assert.rejects(hc.call({ ...base, model: null }), (e: any) => e.code === 'llm_failed')
  assert.equal(h.prepared.length, 3) // 1 + maxRetries 2
})

test('[NFR-24] beforeCall throwing token_cap stops the call before any provider request', async () => {
  const f = fakeCtx()
  const c = createLlmClient(f.ctx, hooks({ beforeCall: () => { throw new SnError('token_cap') } }).h, quietLog)
  await assert.rejects(c.call({ ...base, model: null }), (e: any) => e.code === 'token_cap')
  assert.equal(f.prepared.length, 0)
})

test('abort gives cancelled, the deadline gives timeout, a missing service gives llm_unavailable', async () => {
  const f = fakeCtx(); const c = createLlmClient(f.ctx, hooks().h, quietLog)
  const ac = new AbortController(); ac.abort()
  await assert.rejects(c.call({ ...base, model: null, signal: ac.signal }), (e: any) => e.code === 'cancelled')
  const slow = fakeCtx()
  slow.ctx.llm.prepareCall = async (_c: any, signal: AbortSignal) => new Promise((_r, rej) => signal.addEventListener('abort', () => rej(signal.reason)))
  await assert.rejects(createLlmClient(slow.ctx, hooks().h, quietLog).call({ ...base, model: null, timeoutMs: 20 }), (e: any) => e.code === 'timeout')
  const none = createLlmClient({}, hooks().h, quietLog)
  assert.equal(none.available(), false)
  await assert.rejects(none.call({ ...base, model: null }), (e: any) => e.code === 'llm_unavailable')
  const na = fakeCtx({ throwOn: [0] })
  await assert.rejects(createLlmClient(na.ctx, hooks().h, quietLog).call({ ...base, model: null }), (e: any) => e.code === 'llm_unavailable')
})
