/**
 * ProjectIndex scanner (REQ-11.1, 11.2, 11.3, 11.4). No LLM, async fs only, yields to the event loop every 50 entries.
 *
 * Project rule (decided here, documented for the lead):
 *  - Each non-excluded workspace root is one project of kind 'workspace' (also when the root itself is a git repo).
 *  - Below the root, down to 3 directory levels (root/a/b/c), a directory is a project when:
 *      * it holds a `.git` entry (directory, or file for worktrees/submodules) -> kind 'repo'. A repo inside a workspace,
 *        and a nested clone or submodule inside a repo, is its own project.
 *      * otherwise it holds a package manifest (package.json, pyproject.toml, Cargo.toml, go.mod, pom.xml, build.gradle[.kts])
 *        -> kind 'subproject' (a package of a monorepo, or a standalone package in a workspace).
 *    The walk continues inside projects (still capped at depth 3 from the workspace root), so a package inside a repo is
 *    reported as a 'subproject'. Files are read only from each project's own root (plus specs/<x>/spec.md), so a file is
 *    never attributed to two projects.
 *  - Workspaces are deduplicated by realpath. A workspace nested inside another one is reported once, as its own
 *    'workspace' project; the outer walk skips the nested subtree. Exclusion is per workspace: an excluded workspace is
 *    never read (not even when it is nested inside a scanned one); a non-excluded workspace nested in an excluded one is
 *    scanned, because the user listed and kept it separately (more specific setting wins).
 *  - Skipped directories: hidden (.*), node_modules, dist, build, out, target, vendor, venv, __pycache__, and any name that
 *    matches a secret pattern. Symlinked directories are followed only when their target stays inside the workspace and was
 *    not visited yet (this breaks symlink loops). Symlinked files are read only when the target stays inside the workspace
 *    and its own name is not a secret.
 *  - Files read: README* (at most 2), AGENTS.md, CLAUDE.md, manifests, specs/<dir>/spec.md (newest first); package.json is
 *    reduced to name/description/keywords/dependency names. Never a file whose name (or any directory segment of its
 *    relative path) matches a secret pattern. At most 64 KB of UTF-8 text per project, most important first.
 *  - Caps: 300 projects per scan, 20 s per workspace (partial result + warning), 5,000 entries per directory.
 */
import * as nodeFs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { basename, join, sep, posix, resolve } from 'node:path'
import type { Dirent } from 'node:fs'
import type { Log, ScannedProject } from '../contracts.ts'
import { throwIfAborted } from './llm.ts'

export type ScanFs = Pick<typeof nodeFs, 'readdir' | 'realpath' | 'stat' | 'open'>

export interface ScanConfig {
  fs: ScanFs
  maxDepth: number
  maxProjects: number
  maxBytesPerProject: number
  perWorkspaceMs: number
  yieldEvery: number
  maxEntriesPerDir: number
  maxDirsPerWorkspace: number
}

export const DEFAULT_SCAN: ScanConfig = {
  fs: nodeFs, maxDepth: 3, maxProjects: 300, maxBytesPerProject: 64 * 1024, perWorkspaceMs: 20_000, yieldEvery: 50,
  maxEntriesPerDir: 5000, maxDirsPerWorkspace: 20_000,
}

export const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'venv', '__pycache__', 'bower_components'])
export const MANIFESTS = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts']
const MANIFEST_SET = new Set(MANIFESTS.map((m) => m.toLowerCase()))

/** REQ-11.3 secret patterns (case-insensitive): .env*, *.pem, *.key, *.p12, *.pfx, id_rsa*, id_ed25519*, credentials*, secrets*, *.keystore */
const SECRET_RE = /^(\.env.*|.*\.pem|.*\.key|.*\.p12|.*\.pfx|id_rsa.*|id_ed25519.*|id_dsa.*|id_ecdsa.*|credentials.*|secrets?.*|.*\.keystore|.*\.jks)$/i
export function isSecretName(name: string): boolean { return SECRET_RE.test(name) }
export function isSecretPath(rel: string): boolean { return rel.split(/[\\/]/).some((seg) => seg !== '' && isSecretName(seg)) }

const PER_FILE_CAP: Record<string, number> = { readme: 24 * 1024, agents: 12 * 1024, manifest: 6 * 1024, spec: 12 * 1024 }
const README_RE = /^readme(\.[a-z0-9._-]+)?$/i

class Walker {
  private n = 0
  private cfg: ScanConfig
  private signal: AbortSignal
  constructor(cfg: ScanConfig, signal: AbortSignal) { this.cfg = cfg; this.signal = signal }
  /** Count one processed entry; every cfg.yieldEvery entries give the event loop a turn. */
  async step(): Promise<void> {
    if (++this.n >= this.cfg.yieldEvery) {
      this.n = 0
      await tick()
      throwIfAborted(this.signal)
    }
  }
}

interface WsRun {
  ws: { id: string; title: string }
  root: string               // realpath
  blocked: string[]          // other workspace roots strictly inside root
  deadline: number
  dirs: number
  stopped: boolean
}

function under(p: string, root: string): boolean { return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep) }

export async function scanProjects(
  workspaces: { id: string; title: string; path: string }[], excluded: string[],
  opts: { signal: AbortSignal; log: Log }, cfgIn: Partial<ScanConfig> = {},
): Promise<ScannedProject[]> {
  const cfg: ScanConfig = { ...DEFAULT_SCAN, ...cfgIn }
  const fs = cfg.fs
  const { signal, log } = opts
  const walker = new Walker(cfg, signal)
  throwIfAborted(signal)
  const excludedIds = new Set(excluded ?? [])

  // resolve and dedupe workspaces by realpath; an excluded duplicate excludes the path
  const roots = new Map<string, { ws: { id: string; title: string }; excluded: boolean }>()
  for (const w of (workspaces ?? []).slice(0, 500)) {
    if (!w || typeof w.path !== 'string' || !w.path) continue
    const isExcluded = excludedIds.has(w.id)
    let real: string
    if (isExcluded) real = resolve(w.path)                                 // REQ-11.4: no fs access at all (registry paths are realpaths)
    else {
      try { real = await fs.realpath(w.path) } catch { log.warn('knowledge: workspace path unavailable', { id: w.id }); continue }
    }
    const prev = roots.get(real)
    if (prev) { prev.excluded = prev.excluded || isExcluded; continue }
    roots.set(real, { ws: { id: w.id, title: typeof w.title === 'string' && w.title ? w.title : basename(real) }, excluded: isExcluded })
  }
  const allRoots = [...roots.keys()]

  const out = new Map<string, ScannedProject>()   // by realpath
  const visited = new Set<string>()

  const addProject = async (dir: string, kind: ScannedProject['kind'], entries: Dirent[], run: WsRun) => {
    if (out.has(dir) || out.size >= cfg.maxProjects) return
    const files = await readProjectFiles(dir, entries, run.root, cfg, walker, log)
    const h = createHash('sha256')
    for (const f of files) h.update(f.rel + '\n' + f.text + '\n\u0000')
    out.set(dir, {
      id: createHash('sha1').update(dir).digest('hex'),
      workspaceId: run.ws.id, workspaceTitle: run.ws.title, path: dir,
      name: kind === 'workspace' ? run.ws.title : basename(dir),
      kind, files, contentHash: h.digest('hex'),
    })
  }

  const listDir = async (dir: string): Promise<Dirent[] | null> => {
    try {
      const ents = await fs.readdir(dir, { withFileTypes: true })
      ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      return ents.slice(0, cfg.maxEntriesPerDir)
    } catch { return null }
  }

  const walk = async (dir: string, depth: number, run: WsRun): Promise<void> => {
    if (run.stopped) return
    throwIfAborted(signal)
    if (Date.now() > run.deadline || ++run.dirs > cfg.maxDirsPerWorkspace) {
      run.stopped = true
      log.warn('knowledge: workspace scan cap reached, partial result', { workspaceId: run.ws.id, dirs: run.dirs })
      return
    }
    if (out.size >= cfg.maxProjects) { run.stopped = true; return }
    const entries = await listDir(dir)
    if (!entries) return
    if (depth === 0) await addProject(dir, 'workspace', entries, run)
    else {
      let git = false, manifest = false
      for (const e of entries) {
        await walker.step()
        if (e.name === '.git') git = true
        else if ((e.isFile() || e.isSymbolicLink()) && MANIFEST_SET.has(e.name.toLowerCase())) manifest = true
      }
      if (git) await addProject(dir, 'repo', entries, run)
      else if (manifest) await addProject(dir, 'subproject', entries, run)
    }
    if (depth >= cfg.maxDepth) return
    for (const e of entries) {
      await walker.step()
      if (run.stopped) return
      const name = e.name
      if (name.startsWith('.') || SKIP_DIRS.has(name) || isSecretName(name)) continue
      let child = join(dir, name)
      if (e.isSymbolicLink()) {
        try {
          child = await fs.realpath(child)
          if (!under(child, run.root) || child === run.root) continue   // escapes the workspace, or loops to its root
          if (visited.has(child) || run.blocked.some((b) => under(child, b))) continue
          if (!(await fs.stat(child)).isDirectory()) continue
        } catch { continue }
      } else if (!e.isDirectory()) continue
      if (visited.has(child)) continue                                   // symlink loop or already walked
      if (run.blocked.some((b) => under(child, b))) continue             // nested workspace: scanned on its own (or excluded)
      visited.add(child)
      await walk(child, depth + 1, run)
    }
  }

  for (const [root, info] of roots) {
    if (info.excluded) continue                                           // REQ-11.4: not even listed
    if (out.size >= cfg.maxProjects) { log.warn('knowledge: project cap reached', { max: cfg.maxProjects }); break }
    if (out.has(root)) continue
    const run: WsRun = {
      ws: info.ws, root, blocked: allRoots.filter((r) => r !== root && under(r, root)),
      deadline: Date.now() + cfg.perWorkspaceMs, dirs: 0, stopped: false,
    }
    visited.add(root)
    await walk(root, 0, run)
  }
  return [...out.values()]
}

interface Candidate { rel: string; cat: keyof typeof PER_FILE_CAP; pkg?: boolean }

async function readProjectFiles(dir: string, entries: Dirent[], wsRoot: string, cfg: ScanConfig, walker: Walker, log: Log): Promise<{ rel: string; text: string }[]> {
  const fs = cfg.fs
  const cands: Candidate[] = []
  const byLower = new Map<string, string>()
  for (const e of entries) {
    await walker.step()
    if (e.isFile() || e.isSymbolicLink()) byLower.set(e.name.toLowerCase(), e.name)
  }
  const readmes = [...byLower.values()].filter((n) => README_RE.test(n))
    .sort((a, b) => (a.toLowerCase() === 'readme.md' ? -1 : b.toLowerCase() === 'readme.md' ? 1 : a.length - b.length || (a < b ? -1 : 1)))
  for (const n of readmes.slice(0, 2)) cands.push({ rel: n, cat: 'readme' })
  for (const n of ['agents.md', 'claude.md']) { const real = byLower.get(n); if (real) cands.push({ rel: real, cat: 'agents' }) }
  for (const m of MANIFESTS) { const real = byLower.get(m.toLowerCase()); if (real) cands.push({ rel: real, cat: 'manifest', pkg: m === 'package.json' }) }
  const specsEnt = entries.find((e) => e.name === 'specs' && (e.isDirectory() || e.isSymbolicLink()))
  if (specsEnt) {
    try {
      const subs = (await fs.readdir(join(dir, 'specs'), { withFileTypes: true })).slice(0, cfg.maxEntriesPerDir)
      const names: string[] = []
      for (const s of subs) {
        await walker.step()
        if (s.isDirectory() && !s.name.startsWith('.') && !isSecretName(s.name)) names.push(s.name)
      }
      names.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))                 // newest numbered spec first
      for (const n of names.slice(0, 20)) cands.push({ rel: posix.join('specs', n, 'spec.md'), cat: 'spec' })
    } catch { /* no readable specs dir */ }
  }

  const files: { rel: string; text: string }[] = []
  let budget = cfg.maxBytesPerProject
  for (const c of cands) {
    if (budget <= 0) break
    await walker.step()
    if (isSecretPath(c.rel)) continue                                     // REQ-11.3, before any open()
    const abs = join(dir, ...c.rel.split('/'))
    try {
      const real = await fs.realpath(abs)
      if (!under(real, wsRoot) || isSecretName(basename(real))) continue // symlink escaping the workspace or to a secret
      const st = await fs.stat(real)
      if (!st.isFile()) continue
      const cap = Math.min(PER_FILE_CAP[c.cat], budget)
      let text = await readCapped(fs, real, c.pkg ? 512 * 1024 : cap)
      if (text === null) continue
      if (c.pkg) text = reducePackageJson(text)
      text = capUtf8(text, cap)
      if (!text.trim()) continue
      files.push({ rel: c.rel, text })
      budget -= Buffer.byteLength(text, 'utf8')
    } catch (err) {
      if ((err as { code?: string })?.code !== 'ENOENT') log.warn('knowledge: cannot read project file', { rel: c.rel })
    }
  }
  return files
}

async function readCapped(fs: ScanFs, path: string, maxBytes: number): Promise<string | null> {
  const fh = await fs.open(path, 'r')
  try {
    const buf = Buffer.alloc(maxBytes)
    let off = 0
    while (off < maxBytes) {
      const { bytesRead } = await fh.read(buf, off, maxBytes - off, off)
      if (bytesRead === 0) break
      off += bytesRead
    }
    const bytes = buf.subarray(0, off)
    if (bytes.includes(0)) return null                                     // binary
    return new TextDecoder('utf-8').decode(bytes).replace(/\uFFFD+$/, '')
  } finally { await fh.close() }
}

/** Cut a string to at most maxBytes of UTF-8 without splitting a character. */
export function capUtf8(s: string, maxBytes: number): string {
  if (Buffer.byteLength(s, 'utf8') <= maxBytes) return s
  const b = Buffer.from(s, 'utf8').subarray(0, Math.max(0, maxBytes))
  return new TextDecoder('utf-8').decode(b).replace(/\uFFFD+$/, '')
}

/** package.json -> only name, description, keywords and dependency names (no scripts, config, URLs or tokens). */
export function reducePackageJson(text: string): string {
  let j: Record<string, unknown>
  try { j = JSON.parse(text) } catch { return '' }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return ''
  const names = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v as object).slice(0, 150) : [])
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : null)
  const reduced = {
    name: str(j.name, 200),
    description: str(j.description, 1000),
    keywords: Array.isArray(j.keywords) ? j.keywords.filter((k): k is string => typeof k === 'string').slice(0, 40).map((k) => k.slice(0, 60)) : [],
    dependencies: names(j.dependencies),
    devDependencies: names(j.devDependencies),
    peerDependencies: names(j.peerDependencies),
  }
  return JSON.stringify(reduced, null, 1)
}
