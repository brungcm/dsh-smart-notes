/**
 * File parsing off the DSH event loop: one worker_threads Worker per job (lib/worker.js in the bundle,
 * src/host/worker.ts when running from sources). readerConfig.fileParsing = 'in-process' runs the parser on
 * the calling thread (tests only).
 */
import { Worker } from 'node:worker_threads'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SnError } from '../contracts.ts'
import type { ParseCaps, ParseJob, ParsedDoc } from './parsers/types.ts'
import { readerConfig } from './config.ts'
import { abortError } from './errors.ts'

type JobInput = { type: 'file'; path: string; mime: string; name: string } | { type: 'html'; html: string; url: string }

export function currentCaps(): ParseCaps {
  return { maxTextChars: readerConfig.maxTextChars, maxPages: readerConfig.maxPages, maxSheetRows: readerConfig.maxSheetRows, maxSheetCols: readerConfig.maxSheetCols, maxSheets: readerConfig.maxSheets }
}

function workerUrl(): URL | null {
  for (const rel of ['./worker.js', '../worker.ts']) {
    const u = new URL(rel, import.meta.url)
    try { if (existsSync(fileURLToPath(u))) return u } catch { /* not a file URL */ }
  }
  return null
}

async function inProcess(job: ParseJob): Promise<ParsedDoc> {
  const mod = await import(new URL('./parsers/index.ts', import.meta.url).href)
  return mod.parseJob(job)
}

export async function runParseJob(input: JobInput, signal: AbortSignal): Promise<ParsedDoc> {
  if (signal.aborted) throw abortError(signal)
  const job = { ...input, caps: currentCaps() } as ParseJob
  const mode = readerConfig.fileParsing
  const url = mode === 'in-process' ? null : workerUrl()
  if (!url) {
    if (mode === 'worker') throw new SnError('internal', 'file parsing worker not found')
    return inProcess(job)
  }
  return new Promise<ParsedDoc>((resolve, reject) => {
    const w = new Worker(url, { workerData: job, resourceLimits: { maxOldGenerationSizeMb: 1024 }, stdout: true, stderr: true })
    let done = false
    const end = (fn: () => void) => { if (done) return; done = true; signal.removeEventListener('abort', onAbort); fn(); void w.terminate() }
    const onAbort = () => end(() => reject(abortError(signal)))
    signal.addEventListener('abort', onAbort, { once: true })
    w.once('message', (m: any) => end(() => (m?.ok ? resolve(m.result as ParsedDoc) : reject(new SnError((m?.code ?? 'internal'), String(m?.message ?? 'parse failed'))))))
    w.once('error', (e: any) => end(() => reject(new SnError(/memory/i.test(String(e?.message)) ? 'too_large' : 'internal', String(e?.message ?? e)))))
    w.once('exit', (code) => end(() => reject(new SnError('internal', 'parser worker exited with code ' + code))))
  })
}
