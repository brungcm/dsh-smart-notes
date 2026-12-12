import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editBody, voiceActions } from '../../src/client/logic/voiceActions.ts'
import type { Note } from '../../src/shared/types.ts'

test('[REQ-03.2] recusa substituição ambígua', () => {
  assert.equal(editBody('preço preço',{kind:'replace',before:'preço',text:'valor'}),null)
})
test('[REQ-03.1][REQ-03.3][REQ-04.1][NFR-02] confirmar, editar, iniciar e cancelar', async () => {
  const controller = new AbortController()
  const initial = {id:'1',body:'início',updatedAt:'1'} as Note
  const requests:any[] = []
  const events:string[] = []
  ;(globalThis as any).document = { baseURI:'https://test.invalid/' }
  globalThis.fetch = async (_, options) => {
    const req = JSON.parse(String(options?.body)); requests.push(req)
    return Response.json({ok:true,value:req.patch ? {...initial,...req.patch,updatedAt:'2'} : {sessionId:'s',sent:true}})
  }
  const turn = voiceActions(initial,controller.signal,true,n=>events.push(n.body),()=>{},()=>{},id=>events.push(id))
  const reply = async () => {}
  turn('Adicione à nota: revisar preço',reply)
  assert.equal(requests.length,0)
  await turn('Confirmo',reply)
  await turn('Confirmo',reply)
  turn('Abra uma nova sessão no IGOS para implementar o checklist',reply)
  await turn('Confirmo',reply)
  assert.deepEqual(events,['início\nrevisar preço','s'])
  assert.equal(requests[1].expectedRevision,'2')
  turn('Troque preço por valor',reply)
  controller.abort()
  await turn('Confirmo',reply)
  assert.equal(requests.length,2)
})
