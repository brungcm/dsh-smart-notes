import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startVoice } from '../../src/client/voiceTransport.ts'

function setup() {
  const events: { kind: string; id: string }[] = []
  const api = {
    start: async (id: string) => { events.push({ kind: 'start', id }) },
    stop: async (id: string) => { events.push({ kind: 'stop', id }) },
    active: (_id: string) => true,
  }
  ;(globalThis as any).window = { __dshLiveVoice: api }
  ;(globalThis as any).document = { baseURI: 'https://dsh.test/plugin/' }
  ;(globalThis as any).fetch = async (_url: string, init: RequestInit) => {
    events.push({ kind: 'notify:' + String(init.body).includes('silent'), id: '' })
    return Response.json({ delivered: true, sessionId: JSON.parse(String(init.body)).sessionId, mode: 'silent', via: 'sideband' })
  }
  return events
}

test('[REQ-01.1] starts an isolated note voice call and delivers JSON context silently', async () => {
  const events = setup()
  const controller = new AbortController()
  const stop = await startVoice(JSON.stringify({ language: 'pt', title: 'Nota', body: 'texto' }), controller.signal)
  assert.equal(events[0].kind, 'start')
  assert.equal(events[1].kind, 'notify:true')
  stop()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(events[2].kind, 'stop')
})

test('[REQ-01.3] HTTP 200 without a call must not signal readiness', async () => {
  const events = setup()
  globalThis.fetch = async () => Response.json({ ok: true, delivered: false, hasCall: false })
  await assert.rejects(startVoice('{"language":"pt-BR"}', new AbortController().signal), /did not accept/)
  assert.equal(events.at(-1)?.kind, 'stop')
})

test('[REQ-01.3] rejects invalid context before starting a partial conversation', async () => {
  const events = setup()
  await assert.rejects(() => startVoice('{"title":"missing language"}', new AbortController().signal), /requires language/)
  assert.equal(events.length, 0)
})

test('[REQ-01.2] abort ends only the isolated call', async () => {
  const events = setup()
  const controller = new AbortController()
  await startVoice(JSON.stringify({ language: 'en', body: 'text' }), controller.signal)
  controller.abort()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(events.filter(e => e.kind === 'stop').length, 1)
})

test('[REQ-01.2] onDisconnect fires after an established call disappears', async () => {
  const events = setup()
  let alive = true
  ;(globalThis as any).window.__dshLiveVoice.active = () => alive
  let disconnected = 0
  await startVoice(JSON.stringify({ language: 'en', body: 'text' }), new AbortController().signal, () => { disconnected++ })
  alive = false
  await new Promise(resolve => setTimeout(resolve, 320))
  assert.equal(disconnected, 1)
  assert.equal(events.filter(e => e.kind === 'stop').length, 0)
})
