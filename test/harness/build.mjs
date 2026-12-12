/** Builds the harness bundle (React from node_modules) and copies the DSH theme tokens into test/.out/. Run: node test/harness/build.mjs */
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const out = join(root, 'test', '.out')
await mkdir(out, { recursive: true })

// If src/shared/lang.ts is not there yet (written by another agent), stub it so the harness still builds.
const stubLang = {
  name: 'stub-lang',
  setup(b) {
    b.onResolve({ filter: /shared\/lang\.ts$/ }, (args) => {
      const p = join(args.resolveDir, args.path)
      return existsSync(p) ? undefined : { path: 'stub-lang', namespace: 'stub' }
    })
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export function detectLang(){ return null }', loader: 'js' }))
  },
}

await build({
  entryPoints: [join(here, 'main.tsx')], outfile: join(out, 'harness.js'), bundle: true, platform: 'browser', format: 'iife', target: 'es2022', jsx: 'automatic',
  loader: { '.css': 'text' }, define: { 'process.env.NODE_ENV': '"development"', __SN_VERSION__: '"dev"' }, sourcemap: 'inline', logLevel: 'warning', plugins: [stubLang],
})

const DSH = process.env.DSH_ROOT ?? join(process.env.HOME ?? '', '.nvm/versions/node/v24.22.2/lib/node_modules/@deepseek-ai/dsh')
const themeDir = join(DSH, 'node_modules/@deepseek-ai/dsh-client-ui-theme/src/styles')
let theme = ''
for (const f of ['base.css', 'design-platform.css', 'focus.css']) {
  const p = join(themeDir, f)
  if (existsSync(p)) theme += '/* ' + f + ' */\n' + (await readFile(p, 'utf8')) + '\n'
}
if (!theme) console.warn('DSH theme CSS not found under', themeDir)
await writeFile(join(out, 'theme.css'), theme)
console.log('harness built ->', out)
