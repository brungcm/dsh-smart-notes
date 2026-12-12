/** Browser e2e: sidebar item, board, cards, composer, editor basics, locale and tips tab (REQ-01, REQ-02, REQ-08, REQ-11, NFR-03). */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Browser, Page } from 'puppeteer-core'
import { boardReady, boardSettled, clickText, detailReady, launch, nav, pasteText, pointerClick, startHarness, until, waitCall, withPage, sleep, type Harness } from './helpers.ts'

let h: Harness
let browser: Browser
before(async () => { h = await startHarness(); browser = await launch() })
after(async () => { await browser?.close(); await h?.stop() })

const card = (title: string) => 'article.sn-card[aria-label="' + title + '"]'
async function openComposer(page: Page): Promise<void> {
  await pointerClick(page, '.sn-composer__open')
  await page.waitForSelector('[role="dialog"].sn-editor', { timeout: 8000 })
  await until(page, () => document.activeElement?.classList.contains('sn-editor__body'))
}

test('[REQ-01.1] sidebar lists a "Smart notes" item (registered in sidebar.panellist, translated)', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await page.waitForSelector('.h-side__row .h-side__icon svg')
    const rows = await page.$$eval('.h-side__row', (els) => els.map((e) => ({ text: (e.textContent ?? '').trim(), icon: !!e.querySelector('.h-side__icon svg') })))
    assert.ok(rows.some((r) => r.text === 'Smart notes' && r.icon), 'sidebar rows: ' + JSON.stringify(rows))
    await page.evaluate(() => (window as any).__harness.locale.set('pt'))
    await until(page, () => [...document.querySelectorAll('.h-side__row')].some((e) => e.textContent?.trim() === 'Notas inteligentes'))
  })
})

test('[REQ-01.2] selecting the item shows the board in the main area', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await clickText(page, '.h-side__row', 'Smart notes')
    await page.waitForSelector('main.h-main .sn-app .sn-board .sn-card')
    const r = await page.evaluate(() => ({
      selected: document.querySelector('.h-side__row.is-on')?.textContent?.trim(),
      inMain: !!document.querySelector('main.h-main .sn-board'),
      composer: !!document.querySelector('main.h-main .sn-composer'),
      cards: document.querySelectorAll('main.h-main .sn-card').length,
    }))
    assert.equal(r.selected, 'Smart notes')
    assert.ok(r.inMain && r.composer && r.cards > 0, JSON.stringify(r))
  })
})

test('[REQ-01.5] card shows 3 lines of executive summary, else body', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardReady(page)
    const list = (await waitCall(calls, 'notes.list')).name
    assert.equal(list, 'notes.list')
    const m = await page.evaluate((sel1: string, sel2: string) => {
      const pick = (s: string) => {
        const p = document.querySelector<HTMLElement>(s + ' .sn-card__excerpt')
        if (!p) return null
        const cs = getComputedStyle(p)
        const lh = parseFloat(cs.lineHeight)
        return { text: p.textContent ?? '', clamp: cs.getPropertyValue('-webkit-line-clamp'), lh, h: p.clientHeight, sh: p.scrollHeight }
      }
      return { yt: pick(sel1), ar: pick(sel2) }
    }, card('Spec-driven development with AI agents'), card('ملاحظات عن التصميم الهادئ'))
    assert.ok(m.yt && m.ar, JSON.stringify(m))
    // summary note: the executive summary, cut to 3 lines
    assert.ok(m.yt.text.startsWith('Spec-driven development makes the specification the source of truth'), m.yt.text)
    assert.equal(m.yt.clamp, '3')
    assert.ok(m.yt.h <= Math.ceil(m.yt.lh * 3) + 1, 'excerpt taller than 3 lines: ' + m.yt.h + ' > 3 x ' + m.yt.lh)
    assert.ok(m.yt.sh > m.yt.h, 'long executive summary is clamped')
    // no summary: the body
    assert.ok(m.ar.text.startsWith('التصميم الهادئ يعني'), m.ar.text)
    assert.ok(m.ar.h <= Math.ceil(m.ar.lh * 3) + 1)
  })
})

test('[REQ-01.7] opening a card shows its detail page', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardReady(page)
    await pointerClick(page, card('Specification by example') + ' .sn-card__excerpt')
    await detailReady(page, 'Specification by example')
    assert.ok(calls.some((c) => c.name === 'notes.get' && c.body?.id === 'n-art'))
    assert.equal(await page.$('.sn-board'), null, 'board replaced by the detail page')
    // keyboard path: the card title button
    await clickText(page, '.sn-detail__bar .sn-btn', 'Back to the board')
    await boardReady(page)
    await pointerClick(page, card('Calm interface rules') + ' .sn-card__open')
    await detailReady(page, 'Calm interface rules')
  })
})

test('[REQ-01.8] empty board shows create-first-note state', async () => {
  await withPage(browser, h, { query: 'empty=1' }, async ({ page }) => {
    await page.waitForSelector('.sn-board .sn-empty')
    const e = await page.evaluate(() => ({
      title: document.querySelector('.sn-empty__title')?.textContent,
      action: document.querySelector('.sn-empty .sn-btn--primary')?.textContent?.trim(),
      cards: document.querySelectorAll('.sn-card').length,
    }))
    assert.deepEqual(e, { title: 'Your notes live here', action: 'Create your first note', cards: 0 })
    await pointerClick(page, '.sn-empty .sn-btn--primary')
    await page.waitForSelector('[role="dialog"].sn-editor')
  })
})

test('[REQ-02.1] Take a note opens editor focused on body', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await boardReady(page)
    await openComposer(page)
    const r = await page.evaluate(() => ({
      title: document.querySelector<HTMLInputElement>('.sn-editor .sn-editor__title')?.placeholder,
      titleValue: document.querySelector<HTMLInputElement>('.sn-editor .sn-editor__title')?.value,
      focused: document.activeElement?.className,
      bodyLabel: document.activeElement?.getAttribute('aria-label'),
    }))
    assert.equal(r.title, 'Title')
    assert.equal(r.titleValue, '')
    assert.equal(r.focused, 'sn-editor__body')
    assert.equal(r.bodyLabel, 'Note')
    await page.keyboard.type('Typed straight into the body')
    assert.equal(await page.$eval('.sn-editor__body', (t) => (t as HTMLTextAreaElement).value), 'Typed straight into the body')
  })
})

test('[REQ-02.6] card colour applies in light and dark', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardSettled(page, calls)
    const sel = card('Specification by example')
    const bg = () => page.$eval(sel, (e) => getComputedStyle(e).backgroundColor)
    const token = (name: string) => page.evaluate((n: string) => {
      const p = document.createElement('span'); p.style.color = 'var(' + n + ')'
      document.querySelector('.sn-root')!.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c
    }, name)
    const before = await bg()
    await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }))
    await page.hover(sel)
    await pointerClick(page, sel + ' button[aria-label="Background colour"]')
    await page.waitForSelector('.sn-palette .sn-swatch[aria-label="Mint"]', { visible: true })
    await pointerClick(page, '.sn-palette .sn-swatch[aria-label="Mint"]')
    const up = await waitCall(calls, 'notes.update', (c) => c.body?.id === 'n-art')
    assert.equal(up.body.patch.color, 'mint')
    await until(page, (s: string) => document.querySelector(s)?.classList.contains('sn-note--mint'), 4000, sel)
    const light = await bg(), lightToken = await token('--sn-note-mint')
    assert.equal(light, lightToken, 'light card background is the mint token')
    assert.notEqual(light, before)
    await page.evaluate(() => (window as any).__harness.setTheme(true))
    await sleep(50)
    const dark = await bg(), darkToken = await token('--sn-note-mint')
    assert.equal(dark, darkToken, 'dark card background is the dark mint token')
    assert.notEqual(dark, light, 'dark theme uses its own mint')
    assert.equal(light, 'rgb(226, 246, 211)')
    assert.equal(dark, 'rgb(44, 74, 53)')
  })
})

test('[REQ-02.6] colour picked while a board refresh is in flight stays on the card', async () => {
  // The 2nd notes.list (the refetch after the live "hello" event) is answered by the server at once but delivered 1.5 s later,
  // the way a slow refresh overlaps a user's click.
  await withPage(browser, h, { lag: (name, _b, nth) => (name === 'notes.list' && nth === 2 ? 1500 : 0) }, async ({ page, calls }) => {
    await boardReady(page)
    await waitCall(calls, 'notes.list', (c) => calls.filter((x) => x.name === 'notes.list').indexOf(c) === 1, 5000)
    const sel = card('Specification by example')
    await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }))
    await page.hover(sel)
    await pointerClick(page, sel + ' button[aria-label="Background colour"]')
    await pointerClick(page, '.sn-palette .sn-swatch[aria-label="Mint"]')
    await waitCall(calls, 'notes.update', (c) => c.body?.patch?.color === 'mint')
    await sleep(2500)
    const cls = await page.$eval(sel, (e) => e.className)
    assert.ok(cls.includes('sn-note--mint'), 'card class after the late refresh: ' + cls)
  })
})

test('[REQ-02.10] delete asks for confirmation (in-page dialog, no window.confirm) before moving to Trash', async () => {
  // In the note editor
  await withPage(browser, h, { query: nav({ noteId: 'n-art' }) }, async ({ page, calls, dialogs }) => {
    await detailReady(page, 'Specification by example')
    await clickText(page, '.sn-detail__actions .sn-btn', 'Edit')
    await page.waitForSelector('[role="dialog"].sn-editor')
    await until(page, () => (document.querySelector('.sn-editor__title') as HTMLInputElement | null)?.value === 'Specification by example')
    await pointerClick(page, '.sn-editor button[aria-label="Delete note"]')
    await page.waitForSelector('[role="dialog"].sn-confirm')
    const d = await page.evaluate(() => {
      const c = document.querySelector('[role="dialog"].sn-confirm')!
      return { modal: c.getAttribute('aria-modal'), title: c.querySelector('.sn-h3')?.textContent, buttons: [...c.querySelectorAll('button')].map((b) => b.textContent?.trim()) }
    })
    assert.equal(d.modal, 'true')
    assert.equal(d.title, 'Move this note to Trash?')
    assert.deepEqual(d.buttons, ['Cancel', 'Move to Trash'])
    await sleep(200)
    assert.equal(calls.filter((c) => c.name === 'notes.trash').length, 0, 'nothing trashed before confirming')
    await clickText(page, '.sn-confirm button', 'Cancel')
    await until(page, () => !document.querySelector('.sn-confirm'))
    assert.equal(calls.filter((c) => c.name === 'notes.trash').length, 0, 'Cancel keeps the note')
    await pointerClick(page, '.sn-editor button[aria-label="Delete note"]')
    await page.waitForSelector('[role="dialog"].sn-confirm')
    await clickText(page, '.sn-confirm button', 'Move to Trash')
    const t = await waitCall(calls, 'notes.trash')
    assert.equal(t.body.id, 'n-art')
    assert.deepEqual(dialogs, [], 'no native dialog')
  })
  // From a board card
  await withPage(browser, h, {}, async ({ page, calls, dialogs }) => {
    await boardReady(page)
    await page.$eval(card('Calm interface rules') + ' button[aria-label="Delete"]', (b) => (b as HTMLButtonElement).click())
    await page.waitForSelector('[role="dialog"].sn-confirm')
    await sleep(150)
    assert.equal(calls.filter((c) => c.name === 'notes.trash').length, 0)
    await clickText(page, '.sn-confirm button', 'Move to Trash')
    assert.equal((await waitCall(calls, 'notes.trash')).body.id, 'n-ig')
    await until(page, (s: string) => !document.querySelector(s), 4000, card('Calm interface rules'))
    assert.deepEqual(dialogs, [])
  })
})

test('[REQ-02.13] checklist shows one checkbox item per line', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardReady(page)
    await openComposer(page)
    await page.keyboard.type('Milk')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Eggs')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Bread')
    await pointerClick(page, '.sn-editor button[aria-label="Show checkboxes"]')
    await page.waitForSelector('.sn-checkedit')
    const items = await page.$$eval('.sn-checkedit li:not(.sn-checkedit__add)', (lis) => lis.map((li) => ({
      box: li.querySelector('[role="checkbox"]')?.getAttribute('aria-checked'), text: (li.querySelector('input') as HTMLInputElement | null)?.value,
    })))
    assert.deepEqual(items, [{ box: 'false', text: 'Milk' }, { box: 'false', text: 'Eggs' }, { box: 'false', text: 'Bread' }])
    await pointerClick(page, '.sn-checkedit [role="checkbox"][aria-label="Done: Eggs"]')
    assert.equal(await page.$eval('.sn-checkedit [aria-label="Done: Eggs"]', (b) => b.getAttribute('aria-checked')), 'true')
    const saved = await waitCall(calls, 'notes.update', (c) => Array.isArray(c.body?.patch?.checklist), 6000).catch(() => waitCall(calls, 'notes.create', (c) => Array.isArray(c.body?.checklist)))
    const list = saved.body.patch?.checklist ?? saved.body.checklist
    assert.deepEqual(list.map((i: any) => i.text), ['Milk', 'Eggs', 'Bread'])
  })
})

test('[REQ-08.3] language switch without reload', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await boardReady(page)
    await page.evaluate(() => { (window as any).__noReload = 'same-document' })
    const tabs = () => page.$$eval('.sn-top [role="radio"]', (els) => els.map((e) => e.textContent?.replace(/\d+$/, '').trim()))
    assert.deepEqual(await tabs(), ['Notes', 'Tips'])
    await page.evaluate(() => (window as any).__harness.locale.set('pt'))
    await until(page, () => document.querySelector('.sn-composer__title')?.textContent === 'Criar uma nota…')
    assert.deepEqual(await tabs(), ['Notas', 'Dicas'])
    await page.evaluate(() => (window as any).__harness.locale.set('zh'))
    await until(page, () => document.querySelector('.sn-composer__title')?.textContent === '记一条笔记…')
    assert.deepEqual(await tabs(), ['笔记', '提示'])
    assert.equal(await page.evaluate(() => (window as any).__noReload), 'same-document', 'page was not reloaded')
    assert.ok((await page.$$('.sn-card')).length > 0, 'board still mounted')
  })
})

test('[REQ-08.7] CJK renders; Arabic/Hebrew render right to left', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await boardReady(page)
    // a Hebrew note created through the API joins the board live
    await page.evaluate(() => fetch('api/smart-notes/notes.create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'הערות על עיצוב שקט', body: 'עיצוב שקט פירושו צבע הדגשה אחד ומרווחים נדיבים.' }) }))
    await page.waitForSelector(card('הערות על עיצוב שקט'), { timeout: 8000 })
    const probe = (title: string) => page.$eval(card(title), (a) => {
      const span = a.querySelector('.sn-card__open span') as HTMLElement
      const ex = a.querySelector('.sn-card__excerpt') as HTMLElement | null
      const r = span.getBoundingClientRect()
      return { text: span.textContent, rtl: span.matches(':dir(rtl)'), dir: getComputedStyle(span).direction, w: r.width, h: r.height,
        exRtl: ex ? ex.matches(':dir(rtl)') : null, exAlign: ex ? getComputedStyle(ex).direction : null }
    })
    const zh = await probe('智能笔记的设计原则')
    assert.equal(zh.text, '智能笔记的设计原则')
    assert.ok(zh.w > 60 && zh.h > 10, 'CJK title laid out: ' + JSON.stringify(zh))
    assert.equal(zh.rtl, false)
    const ar = await probe('ملاحظات عن التصميم الهادئ')
    assert.equal(ar.rtl, true, 'Arabic title resolves to rtl')
    assert.equal(ar.dir, 'rtl')
    assert.equal(ar.exRtl, true)
    const he = await probe('הערות על עיצוב שקט')
    assert.equal(he.rtl, true, 'Hebrew title resolves to rtl')
    assert.equal(he.exRtl, true)
    // Latin stays ltr
    const en = await probe('Specification by example')
    assert.equal(en.rtl, false)
    // typing Hebrew in the editor body flips the field to rtl
    await openComposer(page)
    await page.keyboard.type('שלום עולם, זו הערה חדשה')
    assert.equal(await page.$eval('.sn-editor__body', (t) => t.matches(':dir(rtl)')), true)
  })
})

test('[REQ-11.9] Tips tab shows unread count', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await boardReady(page)
    const unread = await page.evaluate(async () => {
      const r = await fetch('api/smart-notes/tips.list', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      return (await r.json()).value.filter((t: any) => !t.readAt).length
    })
    assert.equal(unread, 2, 'fixture has 2 unread tips')
    await until(page, () => !!document.querySelector('.sn-top [role="radio"] .sn-count'))
    const t = await page.evaluate(() => {
      const tab = [...document.querySelectorAll('.sn-top [role="radio"]')].find((e) => e.querySelector('.sn-count'))!
      return { label: tab.querySelector('span:not(.sn-count)')?.textContent, count: tab.querySelector('.sn-count')?.textContent, title: tab.getAttribute('title'),
        live: document.querySelector('.sn-top .sn-sr[aria-live]')?.textContent }
    })
    assert.deepEqual(t, { label: 'Tips', count: String(unread), title: 'Tips, 2 unread', live: 'Tips, 2 unread' })
  })
})

test('[REQ-11.15] Tips tab sits next to Notes tab', async () => {
  await withPage(browser, h, {}, async ({ page }) => {
    await boardReady(page)
    const r = await page.evaluate(() => {
      const group = document.querySelector('.sn-app__inner > header.sn-top [role="radiogroup"]')!
      const opts = [...group.querySelectorAll('[role="radio"]')] as HTMLElement[]
      const a = opts[0].getBoundingClientRect(), b = opts[1].getBoundingClientRect()
      const top = document.querySelector('.sn-app__inner')!.getBoundingClientRect().top
      return { labels: opts.map((o) => o.querySelector('span:not(.sn-count)')?.textContent), adjacent: opts[0].nextElementSibling === opts[1],
        sameRow: Math.abs(a.top - b.top) < 2, gap: b.left - a.right, atTop: a.top - top < 40, checked: opts.map((o) => o.getAttribute('aria-checked')) }
    })
    assert.deepEqual(r.labels, ['Notes', 'Tips'])
    assert.ok(r.adjacent && r.sameRow && r.gap >= 0 && r.gap < 16 && r.atTop, JSON.stringify(r))
    assert.deepEqual(r.checked, ['true', 'false'])
    await clickText(page, '.sn-top [role="radio"]', 'Tips2')
    await page.waitForSelector('.sn-tips .sn-tip')
  })
})

test('[NFR-03] link note created in 2 interactions', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardReady(page)
    const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    // interaction 1: open "Take a note" (focus lands on the body)
    await openComposer(page)
    // interaction 2: paste the link
    await pasteText(page, '.sn-editor__body', url)
    const add = await waitCall(calls, 'sources.addUrl')
    assert.equal(add.body.url, url)
    const created = calls.find((c) => c.name === 'notes.create')
    assert.ok(created, 'the note was created for the source')
    assert.ok(created!.at <= add.at)
    assert.equal(add.body.noteId.startsWith('n-new'), true)
    await page.waitForSelector('.sn-sources .sn-source')
    const row = await page.$eval('.sn-sources .sn-source', (li) => ({ title: li.querySelector('.sn-source__title')?.textContent, sub: li.querySelector('.sn-source__sub')?.textContent }))
    assert.equal(row.title, url)
    assert.equal(row.sub, 'youtube.com')
    assert.equal(await page.$eval('.sn-editor__body', (t) => (t as HTMLTextAreaElement).value), '', 'the pasted link became the source, not body text')
  })
})
