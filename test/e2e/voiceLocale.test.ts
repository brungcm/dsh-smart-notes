import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS } from '../harness/fixtures.ts'
import { launch, nav, startHarness, withPage } from './helpers.ts'

test('[REQ-02.1][REQ-01.1] pt-BR salvo prevalece sobre o DSH em inglês', async () => {
  const h = await startHarness()
  try {
    const browser = await launch()
    try {
      for (const [view, query, words] of [
        ['settings', nav({view:'settings'}), ['Configurações','Idioma do plugin']],
        ['tips', nav({tab:'tips'}), ['Por que ajuda','Como aplicar','Útil']],
        ['detail', nav({noteId:'n-yt'}), ['Conversar por voz']],
      ] as const) {
        await withPage(browser, h, { query, overrides: { 'settings.get': () => ({ ...SETTINGS, languageRule: 'pt-BR' }) } }, async ({page}) => {
          await page.waitForFunction((s: string) => document.body.innerText.includes(s), {}, words[0])
          const text = await page.evaluate(() => document.body.innerText)
          for (const word of words) assert.ok(text.includes(word), word)
          assert.doesNotMatch(text, /Why it helps|Summary defaults|How to apply it/)
          if (process.env.SN_CAPTURE) await page.screenshot({path: ('tmp/' + view + '.png') as `${string}.png` })
        })
      }
    } finally { await browser.close() }
  } finally { await h.stop() }
})
