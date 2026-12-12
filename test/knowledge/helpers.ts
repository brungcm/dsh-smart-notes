/** Test helpers for the knowledge module: fixture copy (dot- renames + symlinks), scripted fake LLM, recording fs. */
import * as fsp from 'node:fs/promises'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { LlmCallOptions, LlmClient, Log } from '../../src/host/contracts.ts'
import type { ScanFs } from '../../src/host/knowledge/scan.ts'

export const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'knowledge', 'tree')

async function copyTree(src: string, dst: string): Promise<void> {
  await fsp.mkdir(dst, { recursive: true })
  for (const e of await fsp.readdir(src, { withFileTypes: true })) {
    const name = e.name.startsWith('dot-') ? '.' + e.name.slice(4) : e.name
    if (e.isDirectory()) await copyTree(join(src, e.name), join(dst, name))
    else await fsp.copyFile(join(src, e.name), join(dst, name))
  }
}

/** Copy the fixture tree to a fresh temp dir and add the symlinks git cannot hold well. Returns the temp root. */
export async function makeTree(): Promise<string> {
  const root = await fsp.realpath(mkdtempSync(join(tmpdir(), 'sn-knowledge-')))
  await copyTree(FIXTURE, root)
  const main = join(root, 'Main Workspace')
  await fsp.symlink('..', join(main, 'app-repo', 'loop'))                       // loop back to the workspace root
  await fsp.symlink('.', join(main, 'deep', 'self'))                            // self loop
  await fsp.symlink(join(root, 'Outside'), join(main, 'escape'))                // escapes the workspace
  await fsp.symlink('../.env', join(main, 'py tool', 'CLAUDE.md'))              // allowlisted name pointing to a secret
  await fsp.symlink('../AGENTS.md', join(main, 'app-repo', 'CLAUDE.md'))        // allowlisted symlink inside the workspace
  return root
}

export async function rmTree(root: string): Promise<void> { await fsp.rm(root, { recursive: true, force: true }) }

export const silentLog: Log & { warns: string[] } = Object.assign(
  { info() {}, error() {}, warn(msg: string) { silentLog.warns.push(msg) } }, { warns: [] as string[] })

export function makeLog(): Log & { warns: string[] } {
  const warns: string[] = []
  return { warns, info() {}, error() {}, warn(msg: string) { warns.push(msg) } }
}

export interface FakeLlm extends LlmClient { calls: LlmCallOptions[] }
/** Scripted LLM: replies are consumed in order; a function reply receives the call options. */
export function fakeLlm(replies: (string | ((o: LlmCallOptions) => string))[]): FakeLlm {
  const calls: LlmCallOptions[] = []
  let i = 0
  return {
    calls,
    available: () => true,
    async call(o) {
      calls.push(o)
      const r = replies[Math.min(i++, replies.length - 1)]
      const text = typeof r === 'function' ? r(o) : r
      return { text, usage: { inputTokens: 10, outputTokens: 10 }, route: { provider: 'fake', model: 'fake-1' }, truncated: false }
    },
    async catalog() { return { dshDefault: null, groups: [] } },
    resolve: (m) => m,
    async supportsImages() { return false },
    async contextWindow() { return null },
  }
}

/** fs/promises wrapper that records every path passed to readdir, open, stat and realpath. */
export function recordingFs(): ScanFs & { opened: string[]; listed: string[]; touched: string[] } {
  const opened: string[] = [], listed: string[] = [], touched: string[] = []
  const rec: any = {
    opened, listed, touched,
    readdir: (p: any, o: any) => { listed.push(String(p)); touched.push(String(p)); return fsp.readdir(p, o) },
    open: (p: any, f: any) => { opened.push(String(p)); touched.push(String(p)); return fsp.open(p, f) },
    stat: (p: any, o?: any) => { touched.push(String(p)); return fsp.stat(p, o) },
    realpath: (p: any, o?: any) => { touched.push(String(p)); return fsp.realpath(p, o) },
  }
  return rec
}

export const ctl = () => new AbortController()
