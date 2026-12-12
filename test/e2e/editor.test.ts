/** Browser e2e: sources in the editor and the summary settings offered with them (REQ-03.2, 03.7–03.9, REQ-09.1, 09.11). */
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page } from 'puppeteer-core'
import { boardSettled, clickText, detailReady, launch, nav, pasteText, pointerClick, sleep, startHarness, until, waitCall, withPage, type Harness } from './helpers.ts'

let h: Harness
let browser: Browser
let dir = ''
before(async () => { h = await startHarness(); browser = await launch(); dir = await mkdtemp(join(tmpdir(), 'sn-e2e-files-')) })
after(async () => { await browser?.close(); await h?.stop(); if (dir) await rm(dir, { recursive: true, force: true }) })

const FRAMEWORKS = ['auto', 'cornell', 'outline', 'mindmap', 'charting', 'sentence', 'boxing', 'zettelkasten']
const FW_LABELS = ['Auto', 'Cornell', 'Outline', 'Mind map', 'Charting', 'Sentence', 'Boxing', 'Zettelkasten']
/** Settings with non-default defaults, so a preset can only come from the settings. */
const SETTINGS = { defaultLength: 'short', defaultFramework: 'outline', languageRule: 'auto', excludedWorkspaces: [], defaultModel: null, dailyTokenCap: null }

async function openComposer(page: Page): Promise<void> {
  await pointerClick(page, '.sn-composer__open')
  await page.waitForSelector('[role="dialog"].sn-editor')
  await until(page, () => document.activeElement?.classList.contains('sn-editor__body'))
}

/** What the editor offers for the summary: visibility of the settings block and the value of each control. */
function summarySettings(page: Page) {
  return page.evaluate(() => {
    const d = document.querySelector('.sn-editor details.sn-sumset') as HTMLDetailsElement
    const field = (label: string) => [...d.querySelectorAll('.sn-field')].find((f) => f.querySelector('.sn-field__label')?.textContent === label)
    const obj = field('Objective')?.querySelector('textarea') as HTMLTextAreaElement | undefined

    const len = field('Length')?.querySelector('[role="radio"][aria-checked="true"]')?.textContent ?? null
    const fw = field('Method')?.querySelector('select') as HTMLSelectElement | undefined
    return {
      open: d.open,
      objectiveVisible: !!obj && obj.checkVisibility(),
      objectivePlaceholder: obj?.placeholder ?? null,
      objectiveValue: obj?.value ?? null,
      length: len,
      lengthOptions: [...(field('Length')?.querySelectorAll('[role="radio"]') ?? [])].map((r) => r.textContent),
      framework: fw?.value ?? null,
    }
  })
}

test('[REQ-03.2] dropped or picked file becomes a source', async () => {
  const md = join(dir, 'reading notes.md'), txt = join(dir, 'agenda.txt')
  await writeFile(md, '# Reading notes\n\nSpecs before code.\n')
  await writeFile(txt, 'Agenda: specs, plan, tasks.\n')
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardSettled(page, calls)
    await openComposer(page)
    // file picker: the Attach button opens the native chooser
    const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5000 }), pointerClick(page, '.sn-editor button[aria-label="Attach file"]')])
    assert.equal(chooser.isMultiple(), true)
    await chooser.accept([md])
    const up = await waitCall(calls, 'upload')
    const u = new URL(up.url)
    assert.match(u.searchParams.get('note') ?? '', /^n-new/)
    assert.equal(decodeURIComponent(up.headers['x-file-name']), 'reading notes.md')
    assert.ok(calls.findIndex((c) => c.name === 'notes.create') < calls.indexOf(up), 'the note exists before the upload')
    await until(page, () => [...document.querySelectorAll('.sn-sources .sn-source__title')].some((e) => e.textContent === 'reading notes.md'))
    // drop on the editor
    await page.evaluate(() => {
      const target = document.querySelector('.sn-editor__scroll')!
      const dt = new DataTransfer()
      dt.items.add(new File(['Agenda: specs, plan, tasks.'], 'dropped agenda.txt', { type: 'text/plain' }))
      target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    })
    const up2 = await waitCall(calls, 'upload', (c) => decodeURIComponent(c.headers['x-file-name'] ?? '') === 'dropped agenda.txt')
    assert.equal(new URL(up2.url).searchParams.get('note'), u.searchParams.get('note'), 'same note')
    await until(page, () => [...document.querySelectorAll('.sn-sources .sn-source__title')].some((e) => e.textContent === 'dropped agenda.txt'))
    assert.equal(await page.$eval('.sn-sources .sn-caption', (e) => e.textContent), '2 of 10')
    void txt
  })
})

test('[REQ-03.7] objective field offered on adding a source', async () => {
  await withPage(browser, h, { overrides: { 'settings.get': () => SETTINGS } }, async ({ page, calls }) => {
    await boardSettled(page, calls)
    await openComposer(page)
    const before = await summarySettings(page)
    assert.equal(before.open, false, 'no source yet: the summary settings stay folded')
    assert.equal(before.objectiveVisible, false)
    await pasteText(page, '.sn-editor__body', 'https://martinfowler.com/articles/exploring-gen-ai.html')
    await waitCall(calls, 'sources.addUrl')
    await until(page, () => (document.querySelector('.sn-editor details.sn-sumset') as HTMLDetailsElement | null)?.open === true)
    const after = await summarySettings(page)
    assert.equal(after.objectiveVisible, true)
    assert.equal(after.objectivePlaceholder, 'What do you want from this content? (optional)')
    assert.equal(after.objectiveValue, '', 'optional: empty by default')
    await page.type('.sn-editor details.sn-sumset textarea', 'Find ideas for the plugin roadmap')
    const saved = await waitCall(calls, 'notes.update', (c) => c.body?.patch?.objective === 'Find ideas for the plugin roadmap', 6000)
    assert.ok(saved)
  })
})

test('[REQ-03.8] length preset from settings when a source is added', async () => {
  await withPage(browser, h, { overrides: { 'settings.get': () => SETTINGS } }, async ({ page, calls }) => {
    await boardSettled(page, calls)
    await openComposer(page)
    await pasteText(page, '.sn-editor__body', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    await waitCall(calls, 'sources.addUrl')
    await until(page, () => (document.querySelector('.sn-editor details.sn-sumset') as HTMLDetailsElement | null)?.open === true)
    const s = await summarySettings(page)
    assert.deepEqual(s.lengthOptions, ['Short', 'Medium', 'Detailed'])
    assert.equal(s.length, 'Short', 'preset to the settings default (short)')
    const created = await waitCall(calls, 'notes.create')
    assert.equal(created.body.length, 'short')
  })
})

test('[REQ-03.9] framework preset from settings when a source is added', async () => {
  await withPage(browser, h, { overrides: { 'settings.get': () => SETTINGS } }, async ({ page, calls }) => {
    await boardSettled(page, calls)
    await openComposer(page)
    await pasteText(page, '.sn-editor__body', 'https://x.com/dshnotes/status/1866123456789012345')
    await waitCall(calls, 'sources.addUrl')
    await until(page, () => (document.querySelector('.sn-editor details.sn-sumset') as HTMLDetailsElement | null)?.open === true)
    const s = await summarySettings(page)
    assert.equal(s.framework, 'outline', 'preset to the settings default (outline)')
    const created = await waitCall(calls, 'notes.create')
    assert.equal(created.body.framework, 'outline')
  })
})

test('[REQ-09.1] framework choices: Auto and the seven frameworks (editor and settings)', async () => {
  await withPage(browser, h, {}, async ({ page, calls }) => {
    await boardSettled(page, calls)
    await openComposer(page)
    const editor = await page.$$eval('.sn-editor details.sn-sumset select', (sels) => {
      const s = sels.find((x) => [...(x as HTMLSelectElement).options].some((o) => o.value === 'zettelkasten')) as HTMLSelectElement
      return [...s.options].map((o) => [o.value, o.textContent])
    })
    assert.deepEqual(editor.map((x) => x[0]), FRAMEWORKS)
    assert.deepEqual(editor.map((x) => x[1]), FW_LABELS)
    await page.keyboard.press('Escape')
    await until(page, () => !document.querySelector('.sn-editor'))
    await pointerClick(page, '.sn-top__views button[aria-label="Settings"]')
    await page.waitForSelector('.sn-settings .sn-fwlist')
    const settings = await page.$$eval('.sn-fwlist .sn-fwopt', (els) => els.map((e) => [(e.querySelector('input') as HTMLInputElement).value, e.querySelector('.sn-fwopt__name')?.textContent, (e.querySelector('.sn-caption')?.textContent ?? '').length > 20]))
    assert.deepEqual(settings.map((x) => x[0]), FRAMEWORKS)
    assert.deepEqual(settings.map((x) => x[1]), FW_LABELS)
    assert.ok(settings.every((x) => x[2]), 'each framework has its description')
  })
})

test('[REQ-09.11] per-note framework leaves default unchanged', async () => {
  await withPage(browser, h, { query: nav({ noteId: 'n-art' }) }, async ({ page, calls }) => {
    await detailReady(page, 'Specification by example')
    await clickText(page, '.sn-detail__actions .sn-btn', 'Edit')
    await page.waitForSelector('[role="dialog"].sn-editor')
    await until(page, () => (document.querySelector('.sn-editor__title') as HTMLInputElement | null)?.value === 'Specification by example')
    await until(page, () => (document.querySelector('.sn-editor details.sn-sumset') as HTMLDetailsElement | null)?.open === true)
    const sel = await page.evaluateHandle(() => [...document.querySelectorAll('.sn-editor details.sn-sumset select')].find((x) => [...(x as HTMLSelectElement).options].some((o) => o.value === 'zettelkasten')))
    await (sel as any).select('boxing')
    const up = await waitCall(calls, 'notes.update', (c) => c.body?.patch?.framework === 'boxing', 6000)
    assert.equal(up.body.id, 'n-art')
    await page.keyboard.press('Escape')
    await until(page, () => !document.querySelector('.sn-editor'))
    await sleep(300)
    assert.equal(calls.filter((c) => c.name === 'settings.update').length, 0, 'no settings.update call')
    const s = await page.evaluate(async () => (await (await fetch('api/smart-notes/settings.get', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json()).value)
    assert.equal(s.defaultFramework, 'auto', 'settings default unchanged')
    // a new note still starts from the settings default
    await clickText(page, '.sn-detail__bar .sn-btn', 'Back to the board')
    await openComposer(page)
    const fw = await page.$$eval('.sn-editor details.sn-sumset select', (sels) => (sels.find((x) => [...(x as HTMLSelectElement).options].some((o) => o.value === 'zettelkasten')) as HTMLSelectElement).value)
    assert.equal(fw, 'auto')
  })
})
