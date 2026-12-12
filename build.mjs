// Builds lib/index.js (Host), lib/worker.js (file parsing worker) and lib/client.js (browser, React from the page).
import { build } from 'esbuild'
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const banner = `/** ${pkg.name} v${pkg.version} */`
await mkdir('lib', { recursive: true })
const hostExternal = ['node:*', '@deepseek-ai/*', 'canvas', '@napi-rs/canvas']
await build({ entryPoints: ['src/host/index.ts'], outfile: 'lib/index.js', bundle: true, platform: 'node', format: 'esm', target: 'node24',
  external: hostExternal, banner: { js: banner + "\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  define: { __SN_VERSION__: JSON.stringify(pkg.version) }, legalComments: 'eof', logLevel: 'warning' })
if (existsSync('src/host/worker.ts')) await build({ entryPoints: ['src/host/worker.ts'], outfile: 'lib/worker.js', bundle: true, platform: 'node', format: 'esm', target: 'node24',
  external: hostExternal, banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }, legalComments: 'eof', logLevel: 'warning' })
if (existsSync('node_modules/pdfjs-dist/standard_fonts')) await cp('node_modules/pdfjs-dist/standard_fonts', 'lib/pdfjs/standard_fonts', { recursive: true })
const out = await build({ entryPoints: ['src/client/index.tsx'], bundle: true, write: false, platform: 'browser', format: 'cjs', target: 'es2022',
  jsx: 'automatic', external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'], loader: { '.css': 'text' },
  minify: true, legalComments: 'none', define: { 'process.env.NODE_ENV': '"production"', __SN_VERSION__: JSON.stringify(pkg.version) }, logLevel: 'warning' })
await writeFile('lib/client.js', `${banner}
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  factory: (require) => {
    var module = { exports: {} }; var exports = module.exports;
${out.outputFiles[0].text}
    return module.exports;
  }
});
`)
console.log('built', pkg.name, pkg.version)
