import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SUMMARY_LANGS, languageOptions, normalizeTag, presetSummaryLang, uiLocaleToIntl } from '../../src/client/logic/langs.ts'

const detect = (t: string) => (/ção|você|não/.test(t) ? 'pt' : /[\u4e00-\u9fff]/.test(t) ? 'zh' : /the|and/.test(t) ? 'en' : null)

test('[REQ-08.4] preset uses the language of the objective typed by the user (>= 20 characters)', () => {
  assert.equal(presetSummaryLang({ objective: 'Quero entender a decisão não óbvia', body: '', uiLocale: 'en', rule: 'auto', detect }), 'pt-BR')
})

test('[REQ-08.4] preset falls back to the body, then to the DSH language, then English', () => {
  assert.equal(presetSummaryLang({ objective: 'curto', body: '这是一个关于智能笔记的很长的句子，用来测试语言检测功能是否正常', uiLocale: 'en', rule: 'auto', detect }), 'zh-CN')
  assert.equal(presetSummaryLang({ objective: '', body: 'short', uiLocale: 'ja', rule: 'auto', detect }), 'ja')
  assert.equal(presetSummaryLang({ objective: '', body: '', uiLocale: 'pt', rule: 'auto', detect }), 'pt-BR')
  assert.equal(presetSummaryLang({ objective: '', body: '', uiLocale: 'ko', rule: 'auto', detect }), 'en')
  assert.equal(presetSummaryLang({ objective: '', body: '', uiLocale: null, rule: 'auto', detect }), 'en')
})

test('[REQ-03.10] a fixed settings rule wins over detection', () => {
  assert.equal(presetSummaryLang({ objective: 'Quero entender a decisão não óbvia', body: '', uiLocale: 'en', rule: 'de', detect }), 'de')
})

test('[REQ-02.1] UI locales map to regional Intl tags for Portuguese dates', () => {
  assert.equal(uiLocaleToIntl('pt'), 'pt-BR')
  assert.equal(uiLocaleToIntl('zh'), 'zh-CN')
  assert.equal(uiLocaleToIntl('en'), 'en')
})

test('[REQ-08.5] the picker offers about 100 BCP 47 languages and keeps an unknown current tag', () => {
  assert.ok(SUMMARY_LANGS.length >= 95 && SUMMARY_LANGS.length <= 110)
  assert.equal(new Set(SUMMARY_LANGS).size, SUMMARY_LANGS.length)
  const opts = languageOptions('en', 'tlh')
  assert.ok(opts.some((o) => o.tag === 'tlh'))
  assert.ok(opts.find((o) => o.tag === 'pt-BR')?.name.length)
  assert.equal(normalizeTag('pt'), 'pt-BR'); assert.equal(normalizeTag('zh'), 'zh-CN')
})
