/** Child processes (yt-dlp, ffmpeg) without a shell, with abort, timeout and capped output. Never blocks the event loop. */
import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { SnError } from '../contracts.ts'
import type { ExternalTools } from '../contracts.ts'
import { abortError } from './errors.ts'

export interface RunResult { code: number; stdout: string; stderr: string }
export interface RunOptions { signal: AbortSignal; timeoutMs: number; maxStdout?: number; env?: Record<string, string> }

/** PATH for children: DSH runs as a LaunchAgent whose PATH may lack Homebrew (yt-dlp needs deno/ffmpeg from there). */
export function toolEnv(tools: ExternalTools): Record<string, string> {
  const dirs = [tools.ytDlp, tools.ffmpeg, process.execPath].filter((x): x is string => !!x).map((p) => dirname(p))
  const path = [...new Set([...dirs, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', ...(process.env.PATH ?? '').split(':').filter(Boolean)])].join(':')
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') env[k] = v
  env.PATH = path
  return env
}

export function run(cmd: string, args: string[], o: RunOptions): Promise<RunResult> {
  if (o.signal.aborted) return Promise.reject(abortError(o.signal))
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: o.env ?? process.env as Record<string, string> })
    const maxOut = o.maxStdout ?? 16 * 1024 * 1024
    const out: Buffer[] = []; let outLen = 0
    let err = ''
    let settled = false
    const finish = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); o.signal.removeEventListener('abort', onAbort); fn() }
    const onAbort = () => { child.kill('SIGKILL'); finish(() => reject(abortError(o.signal))) }
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(() => reject(new SnError('timeout', cmd + ' took too long'))) }, o.timeoutMs)
    ;(timer as any).unref?.()
    o.signal.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (d: Buffer) => { if (outLen < maxOut) { out.push(d); outLen += d.length } })
    child.stderr.on('data', (d: Buffer) => { err += d.toString('utf8'); if (err.length > 64_000) err = err.slice(-32_000) })
    child.on('error', (e) => finish(() => reject(new SnError('unsupported', cmd + ': ' + e.message))))
    child.on('close', (code) => finish(() => resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('utf8'), stderr: err })))
  })
}
