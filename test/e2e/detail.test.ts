/** Browser e2e: note detail page, players, transcript, carousel, summary, languages and tips (REQ-04.22, REQ-05, REQ-06.9, REQ-08.6, REQ-11.11). */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Browser, Page } from 'puppeteer-core'
import { CONTENT, NOTES } from '../harness/fixtures.ts'
import { detailReady, frameOf, launch, nav, pointerClick, sleep, startHarness, until, withPage, type Harness } from './helpers.ts'

let h: Harness
let browser: Browser
before(async () => { h = await startHarness(); browser = await launch() })
after(async () => { await browser?.close(); await h?.stop() })

const fixture = (id: string) => structuredClone(NOTES.find((n) => n.id === id)!)
const shaHex = (n: number) => n.toString(16).padStart(2, '0').repeat(32)

async function ytMessages(page: Page, minCount = 0): Promise<any[]> {
  const t0 = Date.now()
  for (;;) {
    const f = frameOf(page, /youtube-nocookie\.com\/embed\//)
    const msgs: string[] = f ? await f.evaluate(() => (window as any).__msgs ?? []).catch(() => []) : []
    const parsed = msgs.map((m) => { try { return typeof m === 'string' ? JSON.parse(m) : m } catch { return m } })
    if (parsed.length >= minCount && f) return parsed
    if (Date.now() - t0 > 8000) throw new Error('youtube frame messages: ' + JSON.stringify(parsed))
    await sleep(50)
  }
}

test('[REQ-04.22] transcript origin is shown', async () => {
  const cases: [string, string][] = [['manual', 'Captions by the creator'], ['auto', 'Automatic captions'], ['translated', 'Translated captions'], ['local', 'Transcribed on this computer']]
  for (const [origin, label] of cases) {
    const n = fixture('n-yt'); n.sources[0].transcriptOrigin = origin as any
    await withPage(browser, h, { query: nav({ noteId: 'n-yt' }), overrides: { 'notes.get': () => n, 'notes.content': () => CONTENT['n-yt'] } }, async ({ page }) => {
      await detailReady(page)
      await page.waitForSelector('.sn-detail__content .sn-transcript__head .sn-pill')
      const r = await page.evaluate(() => ({
        heading: document.querySelector('.sn-detail__content .sn-h2')?.textContent,
        pill: document.querySelector('.sn-detail__content .sn-transcript__head .sn-pill')?.textContent,
        stamps: document.querySelectorAll('.sn-detail__content .sn-transcript__list li').length,
      }))
      assert.equal(r.heading, 'Transcript')
      assert.equal(r.pill, label, origin)
      assert.equal(r.stamps, 10)
    })
  }
})

test('[REQ-05.1] YouTube note shows embedded player', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-yt' }) }, async ({ page, embedRequests }) => {
    await detailReady(page)
    const f = await page.waitForSelector('.sn-player--youtube .sn-player__frame iframe')
    const src = await f!.evaluate((e) => (e as HTMLIFrameElement).src)
    const u = new URL(src)
    assert.equal(u.origin, 'https://www.youtube-nocookie.com')
    assert.equal(u.pathname, '/embed/Kx6txsLiUT4')
    assert.equal(u.searchParams.get('enablejsapi'), '1')
    assert.equal(u.searchParams.get('origin'), new URL(h.base).origin)
    const box = await f!.boundingBox()
    assert.ok(box && box.width > 200 && Math.abs(box.width / box.height - 16 / 9) < 0.05, '16:9 player: ' + JSON.stringify(box))
    await ytMessages(page, 1)
    assert.ok(embedRequests.some((r) => r.provider === 'youtube'))
  })
})

test('[REQ-05.2] X/Instagram post shows the embedded post', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-x' }) }, async ({ page, embedRequests }) => {
    await detailReady(page, 'Local sponsorship post, four photos')
    const src = await page.$eval('.sn-player--x iframe', (e) => (e as HTMLIFrameElement).src)
    const u = new URL(src)
    assert.equal(u.origin + u.pathname, 'https://platform.twitter.com/embed/Tweet.html')
    assert.equal(u.searchParams.get('id'), '894001459754180609')
    await until(page, () => window.frames.length > 0)
    assert.ok(embedRequests.some((r) => r.provider === 'x'), 'the X embed page was requested')
  })
  await withPage(browser, h, { query: nav({ noteId: 'n-ig' }) }, async ({ page, embedRequests }) => {
    await detailReady(page, 'Calm interface rules')
    const src = await page.$eval('.sn-player--instagram iframe', (e) => (e as HTMLIFrameElement).src)
    assert.equal(src, 'https://www.instagram.com/p/BtOvDOfhvRr/embed/captioned/')
    const allow = await page.$eval('.sn-player--instagram iframe', (e) => e.getAttribute('allow'))
    assert.match(allow ?? '', /encrypted-media/)
    await until(page, () => window.frames.length > 0)
    assert.ok(embedRequests.some((r) => r.provider === 'instagram'))
  })
})

async function assertFallback(page: Page, kind: string, platform: string, href: string, thumbSha: string | null): Promise<void> {
  await page.waitForSelector('.sn-player--' + kind + ' .sn-player__fallback', { timeout: 20_000 })
  const r = await page.$eval('.sn-player--' + kind, (p) => {
    const a = p.querySelector('.sn-player__fallback a') as HTMLAnchorElement | null
    const img = p.querySelector('.sn-player__fallback img') as HTMLImageElement | null
    return { iframe: !!p.querySelector('iframe'), text: a?.textContent, href: a?.href, target: a?.target, rel: a?.rel, img: img?.src ?? null, imgOk: img ? img.complete && img.naturalWidth > 0 : null }
  })
  assert.equal(r.iframe, false)
  assert.equal(r.text, 'Open on ' + platform)
  assert.equal(r.href, href)
  assert.equal(r.target, '_blank')
  assert.match(r.rel ?? '', /noopener/)
  if (thumbSha) { assert.ok(r.img?.includes('sha=' + thumbSha), 'thumbnail: ' + r.img); await until(page, (k: string) => { const i = document.querySelector('.sn-player--' + k + ' .sn-player__fallback img') as HTMLImageElement; return i.complete && i.naturalWidth > 0 }, 5000, kind) }
}

test('[REQ-05.3] refused embed shows thumbnail and Open-on link (YouTube reports embedding disabled)', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-yt' }), embeds: { youtube: 'refuse' } }, async ({ page }) => {
    await detailReady(page)
    await assertFallback(page, 'youtube', 'YouTube', 'https://www.youtube.com/watch?v=Kx6txsLiUT4', shaHex(1))
  })
})

test('[REQ-05.3] embed that never loads falls back after the timeout (Instagram)', { timeout: 40_000 }, async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-ig' }), embeds: { instagram: 'hang' } }, async ({ page }) => {
    await detailReady(page)
    await assertFallback(page, 'instagram', 'Instagram', 'https://www.instagram.com/p/BtOvDOfhvRr/', shaHex(6))
  })
})

test('[REQ-05.3] X refusing the frame (403, X-Frame-Options: DENY) shows the fallback', { timeout: 40_000 }, async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-x' }), embeds: { x: 'deny' } }, async ({ page }) => {
    await detailReady(page)
    await assertFallback(page, 'x', 'X', 'https://x.com/i/status/894001459754180609', shaHex(4))
  })
})

test('[REQ-05.5] timestamp click seeks player', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-yt' }) }, async ({ page }) => {
    await detailReady(page)
    const hello = await ytMessages(page, 2)
    assert.equal(hello[0].event, 'listening')
    // transcript timestamp: segment 3 starts at 194 000 ms (3:14)
    await page.waitForSelector('.sn-transcript__list button.sn-ts')
    const label = await page.$$eval('.sn-transcript__list button.sn-ts', (b) => [b[2].textContent, b[2].getAttribute('aria-label')])
    assert.deepEqual(label, ['3:14', 'Play from 3:14'])
    await page.$$eval('.sn-transcript__list button.sn-ts', (b) => (b[2] as HTMLButtonElement).click())
    let msgs = await ytMessages(page, 4)
    const seek1 = msgs.find((m) => m.func === 'seekTo')
    assert.deepEqual(seek1, { event: 'command', func: 'seekTo', args: [194, true], id: 1, channel: 'widget' })
    assert.ok(msgs.some((m) => m.func === 'playVideo'))
    // summary citation chip: 5:12
    await pointerClick(page, '.sn-detail__main button.sn-cite--btn[aria-label^="Play from 5:12"]')
    msgs = await ytMessages(page, 6)
    const seeks = msgs.filter((m) => m.func === 'seekTo').map((m) => m.args)
    assert.deepEqual(seeks, [[194, true], [312, true]])
  })
})

test('[REQ-05.6] multi-media post shows an ordered carousel', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-x' }) }, async ({ page }) => {
    await detailReady(page)
    await page.waitForSelector('.sn-carousel')
    const r = await page.$eval('.sn-carousel', (c) => ({
      role: c.getAttribute('aria-roledescription'),
      slides: [...c.querySelectorAll('.sn-carousel__item')].map((f) => ({ label: f.getAttribute('aria-label'), sha: new URL((f.querySelector('img') as HTMLImageElement).src).searchParams.get('sha')?.slice(0, 2), cap: f.querySelector('figcaption')?.textContent?.slice(0, 20) })),
      counter: c.querySelector('.sn-carousel__bar .sn-caption')?.textContent,
      prevDisabled: (c.querySelector('button[aria-label="Previous"]') as HTMLButtonElement).disabled,
    }))
    assert.equal(r.role, 'carousel')
    assert.deepEqual(r.slides.map((s) => s.label), ['Media 1 of 4', 'Media 2 of 4', 'Media 3 of 4', 'Media 4 of 4'])
    assert.deepEqual(r.slides.map((s) => s.sha), ['04', '05', '02', '03'], 'original order of the post media')
    assert.equal(r.slides[0].cap, 'The football team in')
    assert.equal(r.counter, '1 of 4')
    assert.equal(r.prevDisabled, true)
    await pointerClick(page, '.sn-carousel button[aria-label="Next"]')
    await until(page, () => document.querySelector('.sn-carousel__bar .sn-caption')?.textContent === '2 of 4')
    await until(page, () => { const t = document.querySelector('.sn-carousel__track') as HTMLElement; const s2 = t.children[1] as HTMLElement; return Math.abs(t.scrollLeft - (s2.offsetLeft - t.offsetLeft)) < 2 }, 4000)
    // a media citation in the summary shows that item
    await pointerClick(page, '.sn-detail__main button.sn-cite--btn:not([aria-label])')
    await until(page, () => document.querySelector('.sn-carousel__bar .sn-caption')?.textContent === '1 of 4')
  })
})

test('[REQ-06.9] summary is read-only', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-yt' }) }, async ({ page }) => {
    await detailReady(page)
    await page.waitForSelector('.sn-detail__main .sn-exec')
    const r = await page.evaluate(() => {
      const secs = [...document.querySelectorAll('.sn-detail__main section')].filter((s) => s.querySelector('#sn-exec, #sn-obj, #sn-sum'))
      const all = secs.flatMap((s) => [s, ...s.querySelectorAll('*')]) as HTMLElement[]
      return {
        sections: secs.map((s) => s.querySelector('h2')?.textContent),
        editable: all.filter((e) => e.isContentEditable || e.hasAttribute('contenteditable')).length,
        fields: secs.reduce((n, s) => n + s.querySelectorAll('input, textarea, select, [role="textbox"]').length, 0),
        buttons: [...new Set(secs.flatMap((s) => [...s.querySelectorAll('button')].map((b) => b.className)))],
      }
    })
    assert.deepEqual(r.sections, ['Executive summary', 'For your objective', 'Summary'])
    assert.equal(r.editable, 0, 'no contenteditable in the summary')
    assert.equal(r.fields, 0, 'no form fields in the summary')
    assert.deepEqual(r.buttons, ['sn-cite sn-cite--btn'], 'only citation (seek) buttons')
    const before = await page.$eval('.sn-exec', (e) => e.textContent)
    await page.click('.sn-exec', { count: 2 })
    await page.keyboard.type('changed')
    await page.keyboard.press('Backspace')
    assert.equal(await page.$eval('.sn-exec', (e) => e.textContent), before)
    // changes go through Regenerate
    assert.ok(await page.$$eval('.sn-detail__actions .sn-btn', (b) => b.some((x) => x.textContent?.trim() === 'Regenerate')))
  })
})

test('[REQ-08.6] detected source language shown', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-zh' }) }, async ({ page }) => {
    await detailReady(page, '智能笔记的设计原则')
    await page.waitForSelector('.sn-srcmeta .sn-caption')
    const r = await page.evaluate(() => ({ header: [...document.querySelectorAll('.sn-detail__meta span')].map((s) => s.textContent), source: document.querySelector('.sn-srcmeta .sn-caption')?.textContent }))
    assert.ok(r.header.includes('Languages: Chinese'), JSON.stringify(r.header))
    assert.match(r.source ?? '', /Language: Chinese/)
  })
  await withPage(browser, h, { query: nav({ noteId: 'n-yt' }) + '&lang=pt' }, async ({ page }) => {
    await detailReady(page)
    const src = await page.$eval('.sn-srcmeta .sn-caption', (e) => e.textContent)
    assert.match(src ?? '', /Inglês/, 'language name in the UI language: ' + src)
  })
})

test('[REQ-11.11] note detail ends with Tips section with why and how', async () => {
  for (const width of [1440, 390]) {
    await withPage(browser, h, { query: nav({ noteId: 'n-yt' }), width }, async ({ page }) => {
      await detailReady(page)
      await page.waitForSelector('.sn-detail__tips .sn-tip')
      const r = await page.evaluate(() => {
        const tips = document.querySelector('.sn-detail__tips') as HTMLElement
        const tip = tips.querySelector('.sn-tip') as HTMLElement
        const blocks = [...tip.querySelectorAll('.sn-tip__block')].map((b) => [b.querySelector('.sn-label-strong')?.textContent, b.querySelector('p')?.textContent])
        const sections = [...document.querySelectorAll('.sn-detail section, .sn-detail .sn-detail__previews')] as HTMLElement[]
        const bottom = (e: HTMLElement) => e.getBoundingClientRect().bottom
        const lowest = sections.reduce((a, b) => (bottom(b) > bottom(a) ? b : a))
        return { heading: tips.querySelector('h2')?.textContent, project: tip.querySelector('.sn-tip__name')?.textContent, blocks, lowest: lowest === tips, tipsBottom: bottom(tips), maxOther: Math.max(...sections.filter((s) => s !== tips).map(bottom)) }
      })
      assert.equal(r.heading, 'Tips')
      assert.equal(r.project, 'dsh-smart-notes')
      assert.equal(r.blocks[0][0], 'Why it helps')
      assert.match(r.blocks[0][1] ?? '', /traceability|trace each requirement/)
      assert.equal(r.blocks[1][0], 'How to apply it')
      assert.match(r.blocks[1][1] ?? '', /traceability matrix/)
      assert.ok(r.lowest, 'width ' + width + ': Tips is the last section (tips bottom ' + r.tipsBottom + ', other max ' + r.maxOther + ')')
    })
  }
})
