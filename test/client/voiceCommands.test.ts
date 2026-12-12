import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCommand } from '../../src/client/logic/voiceCommands.ts'

test('[REQ-03.1] parses explicit append commands in PT-BR and English', () => {
  assert.deepEqual(parseCommand('Anexar: revisar a introdução.'), { kind: 'append', text: 'revisar a introdução' })
  assert.deepEqual(parseCommand('Adicione à nota: revisar preço'), { kind: 'append', text: 'revisar preço' })
  assert.deepEqual(parseCommand('append the text: update roadmap!'), { kind: 'append', text: 'update roadmap' })
})

test('[REQ-03.1] parses explicit replacement commands with ASR punctuation', () => {
  assert.deepEqual(parseCommand('Substituir plano antigo por plano revisado,.'), { kind: 'replace', before: 'plano antigo', text: 'plano revisado' })
  assert.deepEqual(parseCommand('Troque preço por valor'), { kind: 'replace', before: 'preço', text: 'valor' })
  assert.deepEqual(parseCommand('replace draft with final version?'), null)
  assert.deepEqual(parseCommand('replace draft with final version.'), { kind: 'replace', before: 'draft', text: 'final version' })
})

test('[REQ-04.1] parses explicit project session commands', () => {
  assert.deepEqual(parseCommand('Abrir sessão no projeto Atlas para a tarefa revisar o contrato.'), { kind: 'session', project: 'Atlas', task: 'revisar o contrato' })
  assert.deepEqual(parseCommand('Abra uma nova sessão no IGOS para implementar o checklist'), { kind: 'session', project: 'IGOS', task: 'implementar o checklist' })
  assert.deepEqual(parseCommand('open a session in project Apollo for the task fix login'), { kind: 'session', project: 'Apollo', task: 'fix login' })
})

test('[NFR-02] accepts only explicit confirmations and cancellation', () => {
  assert.deepEqual(parseCommand('confirmo!'), { kind: 'confirm' })
  assert.deepEqual(parseCommand('pode salvar.'), { kind: 'confirm' })
  assert.deepEqual(parseCommand('cancelar'), { kind: 'cancel' })
  assert.equal(parseCommand('sim'), null)
})

test('[REQ-03.2] rejects questions and ambiguous natural language', () => {
  assert.equal(parseCommand('Pode anexar esta ideia?'), null)
  assert.equal(parseCommand('What should I replace?'), null)
  assert.equal(parseCommand('anota isso'), null)
  assert.equal(parseCommand('append'), null)
})
