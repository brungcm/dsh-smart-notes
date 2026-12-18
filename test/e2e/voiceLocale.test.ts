import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS } from '../harness/fixtures.ts'
import { launch, nav, startHarness, withPage } from './helpers.ts'

test('[REQ-02.1][REQ-01.1] pt-BR salvo prevalece sobre o DSH em inglês', async () => {
  const h = await startHarness()
  try {
    const browser = await launch()
    try {
      // REQ-01.4
      await withPage(browser,h,{query:nav({tab:'notes'}),overrides:{'settings.get':()=>({...SETTINGS,languageRule:'pt-BR'})}},async ({page})=>{
        await page.waitForSelector('.sn-card')
        assert.equal(await page.$('.sn-card__voice'),null)
        await page.evaluate(()=>{
          const fetchOriginal = window.fetch
          window.fetch = (input,opts) => {
            if(String(input).endsWith('live-voice/config')) return Promise.resolve(Response.json({noteMode:true,selected:'test'}))
            if(String(input).endsWith('live-voice/notify')) return Promise.resolve(Response.json({sessionId:'fixture-session',mode:'silent',via:'sideband',delivered:true}))
            return fetchOriginal(input,opts)
          }
          ;(window as any).__dshLiveVoice={noteMode:true,Panel:()=> 'Transcrição teste',active:()=>true,start:(sid:string)=>{(window as any).started=sid},stop:()=>{}}
          window.dispatchEvent(new Event('dsh-live-voice-change'))
        })
        const selector='.sn-card__actions .sn-card__voice[title="Conversar por voz"]'
        await page.waitForSelector(selector)
        await page.hover('.sn-card')
        assert.equal(await page.$eval(selector,el=>el.textContent),'')
        if(process.env.SN_CAPTURE) await page.screenshot({path:'tmp/cards.png'})
        await page.click(selector)
        await page.waitForFunction(()=> (window as any).started === 'fixture-session' && document.body.innerText.includes('Transcrição teste'), {timeout:5000})
        await page.evaluate(()=>{delete (window as any).__dshLiveVoice;window.dispatchEvent(new Event('dsh-live-voice-change'))})
        await page.waitForSelector('.sn-voice',{hidden:true})
      })
      await withPage(browser,h,{query:nav({tab:'notes'}),overrides:{'settings.get':()=>({...SETTINGS,languageRule:'pt-BR'})}},async ({page})=>{
        await page.waitForSelector('.sn-card')
        await page.evaluate(()=>{(window as any).official=true;window.dispatchEvent(new Event('focus'))})
        await page.waitForSelector('.sn-card__voice[title="Ditado no DSH"]',{timeout:5000})
        await page.evaluate(()=>{
          ;(window as any).__dshLiveVoice={noteMode:true,Panel:()=>null,start:()=>{},stop:()=>{},active:()=>true}
          const original=window.fetch
          window.fetch=(i,o)=>{
            if(!String(i).endsWith('live-voice/config'))return original(i,o)
            if(!(window as any).probed){(window as any).probed=true;return Promise.reject(Error('offline'))}
            ;(window as any).recovered=true
            return Promise.resolve(Response.json({noteMode:true,selected:'test'}))
          }
          window.dispatchEvent(new Event('focus'))
        })
        await page.waitForSelector('.sn-card__voice[title="Conversar por voz"]',{timeout:5000})
        await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
        await page.waitForFunction(()=> (window as any).recovered===true)
        await page.evaluate(()=>{delete (window as any).__dshLiveVoice;window.dispatchEvent(new Event('focus'))})
        await page.waitForSelector('.sn-card__voice[title="Ditado no DSH"]',{timeout:5000})
        await page.click('.sn-card__voice')
        await page.waitForFunction(()=> (window as any).opened==='fixture-session',{timeout:5000})
      })
      for(const fail of ['create','prompt'])await withPage(browser,h,{query:nav({tab:'notes'}),overrides:{'settings.get':()=>({...SETTINGS,languageRule:'pt-BR'})}},async ({page})=>{
        await page.waitForSelector('.sn-card')
        await page.evaluate((fail:string)=>{Object.assign(window,{official:true,fail});window.dispatchEvent(new Event('focus'))},fail)
        await page.waitForSelector('.sn-card__voice')
        await page.click('.sn-card__voice')
        await page.waitForFunction(()=> (window as any).created && document.querySelector('.sn-voice')?.textContent?.includes('Ditado no DSH'),{timeout:5000})
        await page.waitForSelector('.sn-voice [role="alert"]',{timeout:5000})
        assert.deepEqual(await page.evaluate(()=>{const w=window as any;return [w.created,w.prompted||0,!!w.opened,document.body.innerText.includes('Recebido pelo DSH')]}),[1,fail==='prompt'?1:0,false,false])
      })
      for (const [view, query, words] of [
        ['settings', nav({view:'settings'}), ['Configurações','Idioma do plugin']],
        ['tips', nav({tab:'tips'}), ['Por que ajuda','Como aplicar','Útil']],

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
