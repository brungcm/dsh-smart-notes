import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import * as fsp from 'node:fs/promises'
import { join, basename } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { scanProjects, isSecretName, isSecretPath, reducePackageJson } from '../../src/host/knowledge/scan.ts'
import { knowledge } from '../../src/host/knowledge/index.ts'
import { makeTree, rmTree, recordingFs, makeLog, ctl } from './helpers.ts'

let root = ''
let main = ''
before(async () => { root = await makeTree(); main = join(root, 'Main Workspace') })
after(async () => { await rmTree(root) })

const wsList = () => [
  { id: 'ws-main', title: 'Main', path: main },
  { id: 'ws-nested', title: 'Nested', path: join(main, 'Nested WS') },
  { id: 'ws-private', title: 'Private', path: join(main, 'Private WS') },
]

async function scanAll(excluded = ['ws-private'], fs = recordingFs()) {
  const log = makeLog()
  const res = await scanProjects(wsList(), excluded, { signal: ctl().signal, log }, { fs })
  return { res, fs, log, by: (rel: string) => res.find((p) => p.path === (rel ? join(main, rel) : main)) }
}

test('[REQ-11.1] lists the workspace, repos and sub-projects down to 3 directory levels (paths with spaces)', async () => {
  const { res, by } = await scanAll()
  assert.equal(by('')?.kind, 'workspace')
  assert.equal(by('')?.name, 'Main')
  assert.equal(by('app-repo')?.kind, 'repo')
  assert.equal(by('app-repo/packages/web-ui')?.kind, 'subproject', 'package inside a repo is a subproject')
  assert.equal(by('py tool')?.kind, 'subproject', 'path with a space')
  assert.equal(by('deep/a/b')?.kind, 'subproject', 'depth 3 is found')
  assert.equal(by('deep/a/b/c'), undefined, 'depth 4 is not walked')
  const names = res.map((p) => p.name)
  for (const bad of ['evil', 'dist', 'lib', '.hidden', 'Outside']) assert.ok(!names.includes(bad), bad + ' must be skipped')
  for (const p of res) {
    assert.match(p.id, /^[0-9a-f]{40}$/)
    assert.match(p.contentHash, /^[0-9a-f]{64}$/)
  }
  assert.equal(new Set(res.map((p) => p.id)).size, res.length, 'no duplicates')
})

test('[REQ-11.1] a nested workspace is reported once, as its own workspace, with its own projects', async () => {
  const { res } = await scanAll()
  const nested = res.filter((p) => p.path === join(main, 'Nested WS'))
  assert.equal(nested.length, 1)
  assert.equal(nested[0].kind, 'workspace')
  assert.equal(nested[0].workspaceId, 'ws-nested')
  const crate = res.find((p) => p.path === join(main, 'Nested WS', 'rust-crate'))
  assert.equal(crate?.workspaceId, 'ws-nested')
  assert.equal(crate?.kind, 'subproject')
  // same order reversed: still once
  const rev = await scanProjects(wsList().reverse(), ['ws-private'], { signal: ctl().signal, log: makeLog() })
  assert.equal(rev.filter((p) => p.path === join(main, 'Nested WS')).length, 1)
  assert.equal(rev.length, res.length)
})

test('[REQ-11.1] workspaces are deduplicated by realpath', async () => {
  await fsp.symlink(main, join(root, 'main-alias'))
  try {
    const res = await scanProjects([{ id: 'a', title: 'A', path: main }, { id: 'b', title: 'B', path: join(root, 'main-alias') }, { id: 'c', title: 'C', path: main + '/' }],
      [], { signal: ctl().signal, log: makeLog() })
    assert.equal(res.filter((p) => p.kind === 'workspace' && p.path === main).length, 1)
    assert.equal(new Set(res.map((p) => p.path)).size, res.length)
  } finally { await fsp.unlink(join(root, 'main-alias')) }
})

test('[REQ-11.1] symlink loops terminate and symlinks escaping the workspace are not followed', async () => {
  const { res, fs } = await scanAll()
  assert.ok(!fs.touched.some((p) => p.includes(join(root, 'Outside'))), 'Outside never touched')
  assert.ok(!res.some((p) => p.path.includes('loop') || p.path.includes('escape') || p.path.includes('self')))
  assert.ok(fs.listed.length < 60, 'bounded walk: ' + fs.listed.length)
})

test('[REQ-11.2] only allowlisted files are read, most important first, package.json reduced', async () => {
  const { by, fs } = await scanAll()
  const allowed = /^(readme(\.[\w.-]+)?|agents\.md|claude\.md|package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|spec\.md)$/i
  for (const p of fs.opened) assert.match(basename(p), allowed, 'opened ' + p)
  const repo = by('app-repo')!
  assert.deepEqual(repo.files.map((f) => f.rel), ['README.md', 'CLAUDE.md', 'package.json', 'specs/002-rewards/spec.md', 'specs/001-login/spec.md'])
  const pkg = JSON.parse(repo.files.find((f) => f.rel === 'package.json')!.text)
  assert.deepEqual(Object.keys(pkg), ['name', 'description', 'keywords', 'dependencies', 'devDependencies', 'peerDependencies'])
  assert.deepEqual(pkg.dependencies, ['react', 'zod'])
  const ws = by('')!
  assert.deepEqual(ws.files.map((f) => f.rel), ['README.md', 'AGENTS.md'])
  assert.ok(!JSON.stringify(ws).includes('NOT_ALLOWLISTED_MARKER'))
  assert.deepEqual(by('py tool')!.files.map((f) => f.rel), ['README.rst', 'pyproject.toml'])
})

test('[REQ-11.2] at most 64 KB of text per project and the contentHash follows the files read', async () => {
  const big = join(root, 'Big WS')
  await fsp.mkdir(join(big, 'specs', '001-x'), { recursive: true })
  await fsp.writeFile(join(big, 'README.md'), 'r'.repeat(30_000))
  await fsp.writeFile(join(big, 'AGENTS.md'), 'á'.repeat(20_000))   // 2 bytes per char
  await fsp.writeFile(join(big, 'CLAUDE.md'), 'c'.repeat(20_000))
  await fsp.writeFile(join(big, 'specs', '001-x', 'spec.md'), 's'.repeat(40_000))
  try {
    const run = () => scanProjects([{ id: 'big', title: 'Big', path: big }], [], { signal: ctl().signal, log: makeLog() })
    const [p] = await run()
    const total = p.files.reduce((n, f) => n + Buffer.byteLength(f.text, 'utf8'), 0)
    assert.ok(total <= 64 * 1024, 'total ' + total)
    assert.equal(p.files[0].rel, 'README.md')
    assert.ok(!p.files.some((f) => f.text.includes('\uFFFD')), 'no split UTF-8 character')
    const h1 = p.contentHash
    assert.equal((await run())[0].contentHash, h1, 'stable hash')
    await fsp.writeFile(join(big, 'README.md'), 'changed')
    assert.notEqual((await run())[0].contentHash, h1, 'hash changes with content')
  } finally { await rmTree(big) }
})

test('[REQ-11.3] files matching secret patterns are never opened and no secret reaches the output', async () => {
  const { res, fs } = await scanAll()
  const out = JSON.stringify(res)
  assert.ok(!out.includes('SUPERSECRET'), 'a secret leaked into the scan output')
  for (const p of fs.opened) assert.ok(!isSecretPath(p.slice(root.length)), 'opened secret ' + p)
  assert.ok(!fs.opened.some((p) => /\.env|id_rsa|\.pem|credentials|secrets/i.test(p)))
  // allowlisted name symlinked to .env is refused
  const py = res.find((p) => p.path === join(main, 'py tool'))!
  assert.ok(!py.files.some((f) => f.rel === 'CLAUDE.md'))
})

test('[REQ-11.3] secret pattern matcher', () => {
  for (const n of ['.env', '.env.local', '.ENV.production', 'server.pem', 'tls.key', 'cert.p12', 'a.pfx', 'id_rsa', 'id_rsa.pub', 'id_ed25519', 'credentials', 'credentials.json', 'secrets.yaml', 'secret.txt', 'app.keystore'])
    assert.ok(isSecretName(n), n)
  for (const n of ['README.md', 'package.json', 'spec.md', 'AGENTS.md', 'keys.md', 'environment.md']) assert.ok(!isSecretName(n), n)
  assert.ok(isSecretPath('specs/secrets-plan/spec.md'))
  assert.ok(!isSecretPath('specs/001-login/spec.md'))
  assert.equal(reducePackageJson('{"name":"x","scripts":{"a":"TOKEN"},"dependencies":{"b":"1"}}').includes('TOKEN'), false)
})

test('[REQ-11.4] an excluded workspace is never read, even when nested inside a scanned one', async () => {
  const { res, fs } = await scanAll(['ws-private'])
  const priv = join(main, 'Private WS')
  assert.ok(!fs.touched.some((p) => p === priv || p.startsWith(priv + '/')), 'touched excluded workspace')
  assert.ok(!res.some((p) => p.path.startsWith(priv)))
  assert.ok(!JSON.stringify(res).includes('MARKER_EXCLUDED_NEVER_READ'))
  // excluding the outer workspace: nothing of it is read, the nested non-excluded workspace still is
  const r2 = await scanAll(['ws-main', 'ws-private'])
  assert.ok(!r2.res.some((p) => p.workspaceId === 'ws-main'))
  assert.ok(!r2.fs.opened.some((p) => p === join(main, 'README.md') || p === join(main, 'AGENTS.md')))
  assert.ok(r2.res.some((p) => p.workspaceId === 'ws-nested'))
  // contract entry point honours exclusion too
  const r3 = await knowledge.scanProjects(wsList(), ['ws-main', 'ws-nested', 'ws-private'], { signal: ctl().signal, log: makeLog() })
  assert.deepEqual(r3, [])
})

test('[REQ-11.1] caps: at most 300 projects; missing workspace paths are skipped', async () => {
  const many = join(root, 'Many WS')
  for (let i = 0; i < 320; i++) {
    await fsp.mkdir(join(many, 'p' + String(i).padStart(3, '0')), { recursive: true })
    await fsp.writeFile(join(many, 'p' + String(i).padStart(3, '0'), 'go.mod'), 'module p' + i + '\n')
  }
  try {
    const log = makeLog()
    const res = await scanProjects([{ id: 'gone', title: 'Gone', path: join(root, 'does not exist') }, { id: 'many', title: 'Many', path: many }], [], { signal: ctl().signal, log })
    assert.equal(res.length, 300)
    assert.ok(log.warns.some((w) => w.includes('unavailable')))
  } finally { await rmTree(many) }
})

test('[REQ-11.1] the time cap per workspace returns a partial result with a warning', async () => {
  const log = makeLog()
  const res = await scanProjects(wsList(), ['ws-private'], { signal: ctl().signal, log }, { perWorkspaceMs: -1 })
  assert.equal(res.length, 0)
  assert.ok(log.warns.some((w) => w.includes('cap reached')))
})

test('[REQ-11.1] scan respects the abort signal', async () => {
  const c = ctl(); c.abort()
  await assert.rejects(scanProjects(wsList(), [], { signal: c.signal, log: makeLog() }), (e: any) => e.code === 'cancelled')
})

test('scan never blocks the event loop: it yields at least every 50 entries', async () => {
  const wide = join(root, 'Wide WS')
  await fsp.mkdir(join(wide, 'pkg'), { recursive: true })
  await fsp.writeFile(join(wide, 'pkg', 'package.json'), '{"name":"wide"}')
  await Promise.all(Array.from({ length: 3000 }, (_, i) => fsp.writeFile(join(wide, 'pkg', 'f' + i + '.txt'), '')))
  try {
    let ticks = 0, running = true
    const ticker = (async () => { while (running) { await tick(); ticks++ } })()
    const res = await scanProjects([{ id: 'w', title: 'W', path: wide }], [], { signal: ctl().signal, log: makeLog() })
    running = false; await ticker
    assert.equal(res.length, 2)
    // 3000 entries are processed twice (detection + project files) and once more for the walk: >= 3 * 3000 / 50 yields
    assert.ok(ticks >= 150, 'event loop turns during the scan: ' + ticks)
  } finally { await rmTree(wide) }
})
