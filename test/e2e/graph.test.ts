/** Browser e2e: graph legend and opening a note from the graph (REQ-10.7, REQ-10.8). */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Browser } from 'puppeteer-core'
import { detailReady, launch, nav, pointerClick, startHarness, until, withPage, type Harness } from './helpers.ts'

let h: Harness
let browser: Browser
before(async () => { h = await startHarness(); browser = await launch() })
after(async () => { await browser?.close(); await h?.stop() })

test('[REQ-10.7] user links and agent relations use distinct labelled styles', async () => {
  for (const theme of ['light', 'dark']) {
    await withPage(browser, h, { query: nav({ view: 'graph' }) + '&theme=' + theme, reducedMotion: true }, async ({ page }) => {
      await page.waitForSelector('.sn-graph canvas')
      const r = await page.evaluate(() => {
        const legend = document.querySelector('.sn-legend') as HTMLElement
        const items = [...legend.querySelectorAll('.sn-legend__item')].map((i) => {
          const line = i.querySelector('line') as SVGLineElement
          const cs = getComputedStyle(line)
          return { label: i.textContent?.trim(), dash: cs.strokeDasharray, stroke: cs.stroke, width: cs.strokeWidth, visible: line.getBoundingClientRect().width > 10 }
        })
        return { name: legend.getAttribute('aria-label'), items }
      })
      assert.equal(r.name, 'Legend')
      assert.deepEqual(r.items.map((i) => i.label), ['Your link', 'Found by the agent'])
      const [link, agent] = r.items
      assert.ok(link.visible && agent.visible)
      assert.equal(link.dash, 'none', 'user links are solid')
      assert.notEqual(agent.dash, 'none', 'agent relations are dashed')
      assert.notEqual(link.stroke, agent.stroke, theme + ': different colours ' + link.stroke + ' / ' + agent.stroke)
      // the canvas draws both kinds: solid accent and dashed pixels exist (graph has 3 links and 7 agent relations)
      const px = await page.$eval('.sn-graph canvas', (c, linkStroke: string) => {
        const cv = c as HTMLCanvasElement
        const g = cv.getContext('2d')!
        const d = g.getImageData(0, 0, cv.width, cv.height).data
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(linkStroke)!
        const [r0, g0, b0] = [+m[1], +m[2], +m[3]]
        let accent = 0
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - r0) < 6 && Math.abs(d[i + 1] - g0) < 6 && Math.abs(d[i + 2] - b0) < 6) accent++
        return { accent }
      }, link.stroke)
      assert.ok(px.accent > 50, 'link-coloured strokes drawn on the canvas: ' + px.accent)
    })
  }
})

test('[REQ-10.8] selecting a node opens the note (canvas click and node list)', async () => {
  await withPage(browser, h, { query: nav({ view: 'graph' }), reducedMotion: true }, async ({ page, calls }) => {
    await page.waitForSelector('.sn-graph canvas')
    await until(page, () => document.querySelectorAll('.sn-graph__node').length > 0)
    // The coral note ("Before the release") is the only node filled with the coral note colour: find its centre on the canvas.
    const pt = await page.$eval('.sn-graph canvas', (c) => {
      const cv = c as HTMLCanvasElement
      const probe = document.createElement('span'); probe.style.color = 'var(--sn-note-coral)'; cv.parentElement!.appendChild(probe)
      const col = getComputedStyle(probe).color; probe.remove()
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(col)!
      const [r0, g0, b0] = [+m[1], +m[2], +m[3]]
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
      let sx = 0, sy = 0, n = 0
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
        const i = (y * cv.width + x) * 4
        if (d[i + 3] > 250 && Math.abs(d[i] - r0) < 3 && Math.abs(d[i + 1] - g0) < 3 && Math.abs(d[i + 2] - b0) < 3) { sx += x; sy += y; n++ }
      }
      const rect = cv.getBoundingClientRect(), k = rect.width / cv.width
      return n ? { x: rect.left + (sx / n) * k, y: rect.top + (sy / n) * k, n } : null
    })
    assert.ok(pt && pt.n > 30, 'coral node found on the canvas: ' + JSON.stringify(pt))
    await page.mouse.move(pt!.x, pt!.y)
    await until(page, () => (document.querySelector('.sn-graph canvas') as HTMLCanvasElement).style.cursor === 'pointer', 3000)
    await page.mouse.click(pt!.x, pt!.y)
    await detailReady(page, 'Before the release')
    assert.ok(calls.some((c) => c.name === 'notes.get' && c.body?.id === 'n-list'))
  })
  // keyboard / list alternative
  await withPage(browser, h, { query: nav({ view: 'graph' }), reducedMotion: true }, async ({ page }) => {
    await page.waitForSelector('.sn-graph__node')
    const names = await page.$$eval('.sn-graph__node span[dir]', (s) => s.map((e) => e.textContent))
    assert.ok(names.includes('Calm interface rules'))
    await page.evaluate(() => { const b = [...document.querySelectorAll<HTMLButtonElement>('.sn-graph__node')].find((x) => x.textContent?.startsWith('Calm interface rules'))!; b.focus() })
    await page.keyboard.press('Enter')
    await detailReady(page, 'Calm interface rules')
  })
})
