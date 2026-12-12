import assert from 'node:assert/strict'
import test from 'node:test'
import { createDispatcher } from '../../src/host/workspace.ts'

test('[REQ-04.1] cria sessão no workspace DSH exato e entrega tarefa', async () => {
  const calls: unknown[] = []
  const ctx = { workspaceRegistry: { list: () => [{ id: 'w1', title: 'DSH' }] }, remote: { session: {
    async create(input: unknown) { calls.push(['create', input]); return { sessionId: 's1' } },
    async prompt(input: unknown) { calls.push(['prompt', input]); return { accepted: true } },
  } } }
  const result = await createDispatcher(ctx)({ project: 'DSH', task: 'Executar', context: 'ctx', requestId: 'r1' })
  assert.deepEqual(result, { sessionId: 's1', sent: true })
  assert.deepEqual(calls, [['create', { workspaceId: 'w1' }], ['prompt', { requestId: 'r1', sessionId: 's1', mode: 'queue', content: [{ type: 'text', text: 'Task:\nExecutar\n\nContext:\nctx' }] }]])
})

test('[REQ-04.2] rejeita destino ausente ou ambíguo sem criar sessão', async () => {
  for (const list of [[], [{ id: 'a', title: 'DSH' }, { id: 'b', title: 'DSH' }]]) {
    let created = false
    const ctx = { workspaceRegistry: { list: () => list }, remote: { session: { async create() { created = true; return { sessionId: 's' } }, async prompt() { return { accepted: true } } } } }
    await assert.rejects(() => createDispatcher(ctx)({ project: 'DSH', task: 'x', context: '', requestId: 'x' }), /workspace (not found|name is not unique)/)
    assert.equal(created, false)
  }
})

test('[REQ-04.3] requestId deduplica concorrência e retry de prompt é seguro', async () => {
  let creates = 0; let prompts = 0
  const ctx = { workspaceRegistry: { list: () => [{ id: 'w', title: 'DSH' }] }, remote: { session: {
    async create() { creates++; return { sessionId: 's' } },
    async prompt() { prompts++; if (prompts === 1) throw new Error('transient'); return { accepted: true } },
  } } }
  const dispatch = createDispatcher(ctx)
  const [a, b] = await Promise.all([dispatch({ project: 'DSH', task: 'x', context: '', requestId: 'same' }), dispatch({ project: 'DSH', task: 'x', context: '', requestId: 'same' })])
  assert.deepEqual(a, b)
  assert.equal(creates, 1)
  assert.equal(prompts, 2)
})
