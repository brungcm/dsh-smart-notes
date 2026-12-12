/** Frames for the visual review of NFR-22 (Fastic-like look, DSH tokens, stageshow rules): board, detail, tips and settings at
 * 1440 and 390 px, light and dark, written to test/.out/e2e/. The test checks the frames exist and are not blank; the visual
 * judgement against the approved mock is manual. */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'puppeteer-core'
import { E2E_OUT, detailReady, launch, nav, sleep, startHarness, withPage, type Harness } from './helpers.ts'

let h: Harness
let browser: Browser
before(async () => { h = await startHarness(); browser = await launch(); await mkdir(E2E_OUT, { recursive: true }) })
after(async () => { await browser?.close(); await h?.stop() })

const VIEWS: { name: string; query: string; ready: (p: Page) => Promise<void> }[] = [
  { name: 'board', query: '', ready: async (p) => { await p.waitForSelector('.sn-board .sn-card') } },
  { name: 'detail', query: nav({ noteId: 'n-yt' }), ready: async (p) => { await detailReady(p); await p.waitForSelector('.sn-detail__tips .sn-tip') } },
  { name: 'tips', query: nav({ tab: 'tips' }), ready: async (p) => { await p.waitForSelector('.sn-tips .sn-tip') } },
  { name: 'settings', query: nav({ view: 'settings' }), ready: async (p) => { await p.waitForSelector('.sn-settings .sn-wslist .sn-ws') } },
]

test('[NFR-22] frames for visual review are produced (manual review)', { timeout: 180_000 }, async () => {
  const made: string[] = []
  for (const theme of ['light', 'dark']) for (const width of [1440, 390]) for (const v of VIEWS) {
    await withPage(browser, h, { query: (v.query ? v.query + '&' : '') + 'theme=' + theme + '&full=1', width, reducedMotion: true }, async ({ page }) => {
      await v.ready(page)
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: theme }])
      await sleep(800)
      const height = await page.evaluate(() => Math.min(8000, Math.ceil(document.querySelector('.sn-app__inner')!.getBoundingClientRect().bottom)))
      const file = join(E2E_OUT, [v.name, theme, width].join('-') + '.png')
      await page.screenshot({ path: file as `${string}.png`, clip: { x: 0, y: 0, width, height: Math.max(600, height) } })
      const st = await stat(file)
      assert.ok(st.size > 10_000, file + ' is ' + st.size + ' bytes')
      // not blank: many distinct colours and real contrast between the darkest and lightest pixels
      const b64 = (await import('node:fs/promises')).readFile(file).then((b) => b.toString('base64'))
      const stats = await page.evaluate(async (data: string) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
        const g = c.getContext('2d')!; g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        const colours = new Set<number>(); let min = 255, max = 0
        for (let i = 0; i < d.length; i += 4 * 7) { colours.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < min) min = l; if (l > max) max = l }
        return { w: c.width, h: c.height, colours: colours.size, range: max - min }
      }, await b64)
      assert.equal(stats.w, width)
      assert.ok(stats.colours > 200 && stats.range > 120, file + ' looks blank: ' + JSON.stringify(stats))
      made.push(file)
    })
  }
  assert.equal(made.length, 16)
})
