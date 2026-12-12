import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noteSession, existingSession, type Sessions } from '../../src/client/logic/noteSession.ts'
test('[REQ-05.1–4] sessão exclusiva e destino único',async()=>{
  const received:string[]=[]
  const api:Sessions={create:async()=>({sessionId:'real-api-result'}),prompt:async r=>{assert.equal(r.sessionId,'real-api-result');received.push(r.content[0].text);return {accepted:true}},list:async()=>({items:[{sessionId:'other'}]})}
  const ac=new AbortController()
  const a=await noteSession(api,ac.signal,()=> 'contexto integral')
  await Promise.all([a.ask('A'),a.ask('B')])
  assert.equal(received.length,2)
  assert.ok(received[0].includes('contexto integral'))
  assert.ok(!received[1].includes('contexto integral'))
  assert.equal(await existingSession(api,'other',a.sessionId),'other')
  await assert.rejects(existingSession(api,'unavailable',a.sessionId))
  ac.abort();await assert.rejects(a.ask('C'))
})
