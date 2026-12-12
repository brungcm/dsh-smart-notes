/**
 * dsh-smart-notes, Host half: adapts SmartNotesApp to DSH (routes under /api/smart-notes/, ctx.llm, speech-to-text,
 * workspace registry). The Client half (lib/client.js) is loaded through the dsh.client manifest.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SmartNotesApp, ApiError } from './app.ts'
import { createDispatcher } from './workspace.ts'
import * as readers from './readers/index.ts'
import * as ai from './ai/index.ts'
import * as knowledge from './knowledge/index.ts'
import type { Log } from './contracts.ts'

declare const __SN_VERSION__: string
export const VERSION = typeof __SN_VERSION__ === 'string' ? __SN_VERSION__ : '0.0.0-dev'
export const name = 'dsh-smart-notes'
export const inject: string[] = []

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ctx = any
export interface Config { dataDir?: string; maxUploadBytes?: number; workers?: number }

const BODY_LIMIT = 1024 * 1024
const PREFIX = '/api/smart-notes/'

export function apply(ctx: Ctx, config: Config = {}): void {
  const logger = (() => { try { return ctx.logger?.('smart-notes') } catch { return undefined } })()
  const log: Log = {
    info: (m, d) => { try { logger?.info?.(m + (d === undefined ? '' : ' ' + safe(d))) } catch { /* ignore */ } },
    warn: (m, d) => { try { logger?.warn?.(m + (d === undefined ? '' : ' ' + safe(d))) } catch { /* ignore */ } },
    error: (m, d) => { try { logger?.error?.(m + (d === undefined ? '' : ' ' + safe(d))) } catch { /* ignore */ } },
  }
  let app: SmartNotesApp
  try {
    app = new SmartNotesApp({
      dataDir: config?.dataDir || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'smart-notes'),
      workers: Math.min(Math.max(Number(config?.workers) || 2, 1), 4),
      readers, ai, knowledge, log, version: VERSION, fetch: globalThis.fetch.bind(globalThis),
    })
  } catch (e) { log.error('cannot open the smart-notes data folder', String((e as Error)?.message ?? e)); return }   // NFR-19: never break DSH

  ctx.effect(() => { void app.start().catch((e) => log.error('start failed', String(e))); return () => app.stop() }, 'smart-notes: app')

  // LLM (in-process, research/dsh-api.md §b); attachments are optional (vision).
  const holder: { attachments: any } = { attachments: undefined }
  ctx.inject(['attachments'], (c: Ctx) => { holder.attachments = c.attachments; return () => { holder.attachments = undefined } })
  ctx.inject(['llm', 'agentDefaultModel'], (c: Ctx) => {
    const shim = { llm: c.llm, agentDefaultModel: c.agentDefaultModel, get attachments() { return holder.attachments }, on: (ev: string, cb: (...a: unknown[]) => void) => ctx.on(ev, cb) }
    try { app.llm = ai.createLlmClient(shim, app.llmHooks(), log); app.kick() } catch (e) { log.error('llm client failed', String(e)) }
    return () => { app.llm = null }
  })
  ctx.inject(['speechToText'], (c: Ctx) => {
    app.transcriberFactory = () => readers.createTranscriber(c, app.tools, log)
    if (app.toolsReady) { try { app.transcriber = app.transcriberFactory() } catch (e) { log.warn('speech-to-text unavailable', String(e)) } }
    return () => { app.transcriber = null; app.transcriberFactory = null }
  })
  ctx.inject(['workspaceRegistry','sessionController','remoteAccess'], (c: Ctx) => {
    app.dispatchNote = createDispatcher({remote:{session:c.sessionController}, workspaceRegistry:{list: () =>
      c.workspaceRegistry.list().filter((w:any) => c.remoteAccess.allows({kind:'workspace',id:w.id}) && !app.store.settings().excludedWorkspaces.includes(w.id))}})
    return () => { app.dispatchNote = null }
  })
  ctx.inject(['workspaceRegistry'], (c: Ctx) => {
    app.workspaces = () => { try { return (c.workspaceRegistry.list() as any[]).map((w) => ({ id: String(w.id), title: String(w.title ?? ''), path: String(w.path) })) } catch { return [] } }
    return () => { app.workspaces = null }
  })

  ctx.inject(['connection'], (c: Ctx) => {
    const reg = c.connection?.fetch?.register
    if (typeof reg !== 'function') { log.error('connection.fetch.register unavailable'); return }
    const add = (path: string, methods: string[], requestBody: 'buffered' | 'streaming', fetch: (req: Request) => Promise<Response> | Response): void => {
      c.effect(() => c.connection.fetch.register({ path: PREFIX + path, methods, requestBody, fetch: async (req: Request) => {
        try { return await fetch(req) } catch (e) { log.error('route ' + path + ' crashed', String((e as Error)?.stack ?? e)); return Response.json({ ok: false, code: 'internal', message: 'internal error' }, { status: 500 }) }
      } }), 'smart-notes: ' + path)
    }
    add('version', ['GET', 'POST'], 'buffered', () => Response.json({ ok: true, value: { version: VERSION } }, { headers: { 'cache-control': 'no-store' } }))
    for (const route of Object.keys(app.api)) {
      if (route === 'version') continue
      add(route, ['POST'], 'buffered', async (req) => {
        const declared = Number(req.headers.get('content-length') ?? 0)
        if (declared > BODY_LIMIT) return Response.json({ ok: false, code: 'too_large', message: 'request too large' }, { status: 413 })
        const raw = await req.text()
        if (raw.length > BODY_LIMIT) return Response.json({ ok: false, code: 'too_large', message: 'request too large' }, { status: 413 })
        let body: unknown = {}
        try { body = raw.trim() ? JSON.parse(raw) : {} } catch { return Response.json({ ok: false, code: 'bad_request', message: 'body must be JSON' }, { status: 400 }) }
        try {
          const value = await app.call(route, body)
          return Response.json({ ok: true, value: value ?? {} }, { headers: { 'cache-control': 'no-store' } })
        } catch (e) {
          const err = e as ApiError & { status?: number; code?: string }
          const status = typeof err.status === 'number' ? err.status : 500
          if (status >= 500) log.error('route ' + route + ' failed', String(err?.stack ?? err))
          return Response.json({ ok: false, code: err.code ?? 'internal', message: String(err.message ?? 'error'), ...(err.data ? { data: err.data } : {}) }, { status, headers: { 'cache-control': 'no-store' } })
        }
      })
    }
    add('upload', ['POST'], 'streaming', (req) => app.upload(req))
    add('file', ['GET', 'HEAD'], 'buffered', (req) => app.file(req))
    add('events', ['GET'], 'buffered', (req) => app.events(req))
  })
}

function safe(d: unknown): string { try { return typeof d === 'string' ? d.slice(0, 2000) : JSON.stringify(d).slice(0, 2000) } catch { return String(d) } }
