/** Browser e2e: layout widths, keyboard, accessible names, contrast and reduced motion (NFR-01, NFR-04–NFR-07). */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Browser, Page } from 'puppeteer-core'
import { boardSettled, detailReady, launch, nav, pointerClick, sleep, startHarness, until, waitCall, withPage, type Harness } from './helpers.ts'

let h: Harness
let browser: Browser
before(async () => { h = await startHarness(); browser = await launch() })
after(async () => { await browser?.close(); await h?.stop() })

type View = { name: string; query: string; ready: (p: Page) => Promise<void> }
const VIEWS: View[] = [
  { name: 'board', query: '', ready: async (p) => { await p.waitForSelector('.sn-board .sn-card'); await sleep(400) } },
  { name: 'detail', query: nav({ noteId: 'n-yt' }), ready: async (p) => { await detailReady(p); await p.waitForSelector('.sn-detail__tips .sn-tip'); await p.waitForSelector('.sn-transcript'); await sleep(400) } },
  { name: 'tips', query: nav({ tab: 'tips' }), ready: async (p) => { await p.waitForSelector('.sn-tips .sn-tip'); await sleep(200) } },
  { name: 'settings', query: nav({ view: 'settings' }), ready: async (p) => { await p.waitForSelector('.sn-settings .sn-kv'); await p.waitForSelector('.sn-wslist .sn-ws'); await sleep(200) } },
]
const view = (n: string) => VIEWS.find((v) => v.name === n)!

/* ---------------- NFR-01 ---------------- */
test('[NFR-01] no horizontal page scroll from 360 to 2560 px (board, detail, settings)', async () => {
  const problems: string[] = []
  for (const width of [360, 768, 1440, 2560]) {
    for (const v of ['board', 'detail', 'settings'].map(view)) {
      await withPage(browser, h, { query: v.query, width }, async ({ page }) => {
        await v.ready(page)
        const r = await page.evaluate(() => {
          const doc = document.scrollingElement as HTMLElement
          const sc = document.querySelector('.sn-app__scroll') as HTMLElement
          // elements sticking out of the viewport that no scroll/clip container of their own holds
          const vw = window.innerWidth
          const out: string[] = []
          for (const el of document.querySelectorAll<HTMLElement>('.sn-app__inner *')) {
            const r = el.getBoundingClientRect()
            if (r.width === 0 || r.right <= vw + 1) continue
            let held = false
            for (let a = el.parentElement; a && a !== sc; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if (ox !== 'visible') { held = true; break } }
            if (!held) out.push((el.className || el.tagName) + ' right=' + Math.round(r.right))
          }
          return { docOver: doc.scrollWidth - doc.clientWidth, appOver: sc.scrollWidth - sc.clientWidth, out: out.slice(0, 5) }
        })
        if (r.docOver > 0 || r.appOver > 0 || r.out.length) problems.push(v.name + '@' + width + ': ' + JSON.stringify(r))
      })
    }
  }
  assert.deepEqual(problems, [])
})

/* ---------------- NFR-04 ---------------- */
async function focusInfo(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement
    const cs = getComputedStyle(el)
    return { cls: el.className, tag: el.tagName, fv: el.matches(':focus-visible'), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1, shadow: cs.boxShadow !== 'none', text: (el.textContent ?? '').trim().slice(0, 40), label: el.getAttribute('aria-label') }
  })
}
async function tabTo(page: Page, match: (f: Awaited<ReturnType<typeof focusInfo>>) => boolean, max = 80, back = false) {
  const seen: string[] = []
  for (let i = 0; i < max; i++) {
    if (back) { await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift') } else await page.keyboard.press('Tab')
    const f = await focusInfo(page)
    if (match(f)) return f
    seen.push(f.tag + '.' + String(f.cls).split(' ')[0] + ':' + (f.text || f.label || ''))
  }
  throw new Error('focus never reached the target; path: ' + seen.slice(0, 25).join(' | '))
}

test('[NFR-04] keyboard-only walkthrough with visible focus', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardSettled(page, calls)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    // Tab to "Take a note"
    const composer = await tabTo(page, (f) => String(f.cls).includes('sn-composer__open'))
    assert.ok(composer.fv && (composer.outline || composer.shadow), 'visible focus on Take a note: ' + JSON.stringify(composer))
    await page.keyboard.press('Enter')
    await page.waitForSelector('[role="dialog"].sn-editor')
    await until(page, () => document.activeElement?.classList.contains('sn-editor__body'))
    await page.keyboard.type('Written with the keyboard only')
    await page.keyboard.press('Escape')
    await until(page, () => !document.querySelector('.sn-editor'))
    const created = await waitCall(calls, 'notes.create')
    assert.equal(created.body.body, 'Written with the keyboard only')
    const back = await focusInfo(page)
    assert.ok(String(back.cls).includes('sn-composer__open'), 'focus returns to Take a note: ' + JSON.stringify(back))
    // Tab to a card and open it with Enter
    const cardBtn = await tabTo(page, (f) => String(f.cls).includes('sn-card__open'))
    assert.ok(cardBtn.fv && (cardBtn.outline || cardBtn.shadow), 'visible focus on the card: ' + JSON.stringify(cardBtn))
    const opened = await page.evaluate(() => (document.activeElement as HTMLElement).closest('article')?.getAttribute('aria-label'))
    // the card's actions become visible while it has focus
    await until(page, () => getComputedStyle((document.activeElement as HTMLElement).closest('article')!.querySelector('.sn-card__actions')!).opacity === '1', 2000)
    await page.keyboard.press('Enter')
    await detailReady(page, opened ?? undefined)
    // back to the board by keyboard
    await tabTo(page, (f) => f.text === 'Back to the board', 40)
    await page.keyboard.press('Enter')
    await page.waitForSelector('.sn-board .sn-card')
    // the Tips tab by arrow keys in the tab group
    const tab = await tabTo(page, (f) => f.tag === 'BUTTON' && String(f.text).startsWith('Notes'), 40, true)
    assert.ok(tab.fv && (tab.outline || tab.shadow))
    await page.keyboard.press('ArrowRight')
    await page.waitForSelector('.sn-tips .sn-tip')
  })
})

/* ---------------- NFR-05 ---------------- */
async function unnamed(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bad: string[] = []
    const sel = 'button, a[href], [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], [role="option"], summary'
    for (const el of document.querySelectorAll<HTMLElement>('.sn-root ' + sel.split(', ').join(', .sn-root '))) {
      if (!el.checkVisibility() && !el.closest('.sn-card__actions, .sn-card__pin, .sn-checkedit')) continue
      const text = (el.innerText ?? el.textContent ?? '').trim()
      if (text) continue // has visible text
      const lb = el.getAttribute('aria-labelledby')
      const name = (el.getAttribute('aria-label') ?? '').trim() || (lb ? lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim() : '') || (el.getAttribute('title') ?? '').trim()
      if (!name) bad.push(el.outerHTML.slice(0, 160))
    }
    return bad
  })
}

test('[NFR-05] every icon-only control has an accessible name', async () => {
  const bad: string[] = []
  const count = async (page: Page) => page.$$eval('.sn-root button, .sn-root a[href]', (els) => els.filter((e) => !(e as HTMLElement).innerText?.trim()).length)
  let iconOnly = 0
  for (const v of VIEWS) {
    await withPage(browser, h, { query: v.query }, async ({ page }) => {
      await v.ready(page)
      iconOnly += await count(page)
      bad.push(...(await unnamed(page)).map((b) => v.name + ': ' + b))
      if (v.name === 'board') {
        // card palette and the editor (new note, checklist mode, with a source)
        const card = 'article.sn-card[aria-label="Specification by example"]'
        await page.$eval(card, (e) => e.scrollIntoView({ block: 'center' }))
        await page.hover(card)
        await pointerClick(page, card + ' button[aria-label="Background colour"]')
        await page.waitForSelector('.sn-palette .sn-swatch', { visible: true })
        bad.push(...(await unnamed(page)).map((b) => 'palette: ' + b))
        await page.keyboard.press('Escape')
        await pointerClick(page, '.sn-composer__open')
        await page.waitForSelector('[role="dialog"].sn-editor')
        await page.keyboard.type('one\ntwo')
        await pointerClick(page, '.sn-editor button[aria-label="Show checkboxes"]')
        await page.waitForSelector('.sn-checkedit [role="checkbox"]')
        iconOnly += await count(page)
        bad.push(...(await unnamed(page)).map((b) => 'editor: ' + b))
      }
    })
  }
  await withPage(browser, h, { query: nav({ view: 'graph' }), reducedMotion: true }, async ({ page }) => {
    await page.waitForSelector('.sn-graph__node')
    bad.push(...(await unnamed(page)).map((b) => 'graph: ' + b))
  })
  await withPage(browser, h, { query: nav({ noteId: 'n-x' }) }, async ({ page }) => {
    await page.waitForSelector('.sn-carousel')
    bad.push(...(await unnamed(page)).map((b) => 'carousel: ' + b))
  })
  assert.ok(iconOnly > 20, 'icon-only controls were found: ' + iconOnly)
  assert.deepEqual(bad, [])
})

/* ---------------- NFR-06 ---------------- */
interface Low { where: string; text: string; ratio: number; need: number; fg: string; bg: string }
async function lowContrast(page: Page, where: string, scope = '.sn-root'): Promise<Low[]> {
  return page.evaluate((where: string, scope: string) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1
    const g = cv.getContext('2d', { willReadFrequently: true })!
    const rgba = (css: string): number[] => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = css; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
    const alphaOf = (css: string): number => { const m = /\/\s*([\d.]+%?)\s*\)$|rgba\([^)]*,\s*([\d.]+)\)$/.exec(css); if (!m) return css === 'transparent' ? 0 : 1; const v = m[1] ?? m[2]; return v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v) }
    const over = (top: number[], a: number, bot: number[]) => [0, 1, 2].map((i) => top[i] * a + bot[i] * (1 - a))
    const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
    const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
    const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const bgOf = (el: Element): number[] => {
      const layers: { c: number[]; a: number }[] = []
      for (let e: Element | null = el; e; e = e.parentElement) {
        const css = getComputedStyle(e).backgroundColor
        const a = alphaOf(css)
        if (a > 0) { layers.push({ c: rgba(css), a }); if (a >= 1) break }
      }
      let c = layers.length && layers[layers.length - 1].a >= 1 ? layers.pop()!.c.slice(0, 3) : [255, 255, 255]
      for (let i = layers.length - 1; i >= 0; i--) c = over(layers[i].c, layers[i].a, c)
      return c
    }
    const opacity = (el: Element) => { let o = 1; for (let e: Element | null = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o }
    const out: Low[] = []
    const seen = new Set<string>()
    for (const el of document.querySelectorAll<HTMLElement>(scope + ' *')) {
      if (el instanceof SVGElement || el.closest('svg, .sn-sr')) continue
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && (n.textContent ?? '').trim()).map((n) => n.textContent!.trim()).join(' ')
      if (!own) continue
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      if (el.closest(':disabled, [aria-disabled="true"]') || opacity(el) < 0.99) continue // inactive or deliberately faded
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue
      const cs = getComputedStyle(el)
      const bg = bgOf(el)
      const fgCss = cs.color
      const fg = over(rgba(fgCss), alphaOf(fgCss), bg)
      const size = parseFloat(cs.fontSize), weight = parseInt(cs.fontWeight, 10)
      const large = size >= 24 || (size >= 18.66 && weight >= 700)
      const need = large ? 3 : 4.5
      const k = ratio(fg, bg)
      if (k + 0.005 < need) {
        const key = el.className + '|' + fgCss + '|' + bg.join(',')
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ where, text: (el.className ? '.' + String(el.className).split(' ').join('.') : el.tagName) + ' "' + own.slice(0, 30) + '"', ratio: Math.round(k * 100) / 100, need, fg: fg.map(Math.round).join(','), bg: bg.map(Math.round).join(',') })
      }
    }
    return out
  }, where, scope)
}

async function contrastFor(theme: 'light' | 'dark'): Promise<Low[]> {
  const low: Low[] = []
  for (const v of VIEWS) {
    await withPage(browser, h, { query: v.query + (v.query ? '&' : '') + 'theme=' + theme, reducedMotion: true }, async ({ page }) => {
      await v.ready(page)
      low.push(...(await lowContrast(page, v.name + '/' + theme)))
      if (v.name === 'board') {
        await pointerClick(page, '.sn-composer__open')
        await page.waitForSelector('[role="dialog"].sn-editor')
        await page.keyboard.type('Contrast check')
        await sleep(200)
        low.push(...(await lowContrast(page, 'editor/' + theme, '.sn-portal [role="dialog"]')))
      }
    })
  }
  return low
}

for (const theme of ['light', 'dark'] as const) {
  test('[NFR-06] WCAG AA contrast in ' + theme + ' theme (text >= 4.5:1, large text >= 3:1)', async () => {
    const low = await contrastFor(theme)
    assert.deepEqual(low, [], low.map((l) => l.where + ' ' + l.text + ' ' + l.ratio + ' < ' + l.need + ' fg ' + l.fg + ' bg ' + l.bg).join('\n'))
  })
}

/* ---------------- NFR-07 ---------------- */
async function motion(page: Page) {
  return page.evaluate(() => {
    const moving: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('.sn-root, .sn-root *')) {
      const cs = getComputedStyle(el)
      const anim = cs.animationName !== 'none' && cs.animationDuration.split(',').some((d) => parseFloat(d) > 0)
      const trans = cs.transitionDuration.split(',').some((d) => parseFloat(d) > 0)
      if (anim || trans) moving.push(String(el.className).slice(0, 40) + (anim ? ' animation' : '') + (trans ? ' transition' : ''))
    }
    return { running: document.getAnimations().length, moving: [...new Set(moving)].slice(0, 12), smooth: getComputedStyle(document.querySelector('.sn-app__scroll')!).scrollBehavior }
  })
}

test('[NFR-07] reduced motion disables animation', async () => {
  // control: without the setting, spinners and transitions exist (the check can fail)
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardSettled(page, calls)
    const m = await motion(page)
    assert.ok(m.running > 0 && m.moving.length > 0, 'animations exist without reduced motion: ' + JSON.stringify(m))
  })
  await withPage(browser, h, { reducedMotion: true }, async ({ page, calls }) => {
    await boardSettled(page, calls)
    assert.ok(await page.$('.sn-status--reading .sn-spin'), 'a spinner is on the board')
    const card = 'article.sn-card[aria-label="Specification by example"]'
    await page.hover(card)
    await sleep(50)
    let m = await motion(page)
    assert.deepEqual({ running: m.running, moving: m.moving }, { running: 0, moving: [] }, 'board')
    await pointerClick(page, '.sn-composer__open')
    await page.waitForSelector('[role="dialog"].sn-editor')
    m = await motion(page)
    assert.deepEqual({ running: m.running, moving: m.moving }, { running: 0, moving: [] }, 'editor')
    await page.keyboard.press('Escape')
  })
  await withPage(browser, h, { query: nav({ noteId: 'n-x' }), reducedMotion: true }, async ({ page }) => {
    await detailReady(page)
    await page.waitForSelector('.sn-carousel')
    await pointerClick(page, '.sn-carousel button[aria-label="Next"]')
    const m = await motion(page)
    assert.deepEqual({ running: m.running, moving: m.moving }, { running: 0, moving: [] }, 'detail')
    // the carousel jumps (no smooth scroll): already on slide 2 right after the click
    assert.equal(await page.$eval('.sn-carousel__track', (t) => { const s = (t as HTMLElement).children[1] as HTMLElement; return Math.abs((t as HTMLElement).scrollLeft - (s.offsetLeft - (t as HTMLElement).offsetLeft)) < 2 }), true)
  })
})
