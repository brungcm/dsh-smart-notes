import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DICTS, translate } from '../../src/client/i18n/index.ts'
import en from '../../src/client/i18n/en.ts'
import { pickUiLocale } from '../../src/client/logic/langs.ts'
import type { ReasonCode } from '../../src/shared/types.ts'

const LOCALES = ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt'] as const
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('[REQ-08.1] all 8 dictionaries have every English key, non-empty, with the same placeholders', () => {
  const keys = Object.keys(en)
  for (const l of LOCALES) {
    const d = DICTS[l] as Record<string, string>
    assert.ok(d, 'missing dictionary ' + l)
    for (const k of keys) {
      assert.equal(typeof d[k], 'string', l + ' misses ' + k)
      assert.ok(d[k].trim().length > 0 || k === 'zettel.links', l + ' has an empty ' + k)
      assert.deepEqual(placeholders(d[k]), placeholders((en as Record<string, string>)[k]), l + ' placeholders differ for ' + k)
    }
    assert.deepEqual(Object.keys(d).filter((k) => !(k in en)), [], l + ' has extra keys')
  }
})

test('[REQ-08.1] the DSH locale picks its dictionary', () => {
  assert.equal(pickUiLocale('zh'), 'zh')
  assert.equal(pickUiLocale('zh-CN'), 'zh')
  assert.equal(pickUiLocale('pt-BR'), 'pt')
  assert.equal(pickUiLocale('ja'), 'ja')
  assert.equal(translate('pt', 'tab.notes'), 'Notas')
  assert.equal(translate('zh', 'tab.tips'), '提示')
})

test('[REQ-08.2] other DSH languages fall back to English', () => {
  assert.equal(pickUiLocale('ko'), 'en')
  assert.equal(pickUiLocale(''), 'en')
  assert.equal(pickUiLocale(undefined), 'en')
  assert.equal(translate(pickUiLocale('it'), 'tab.notes'), 'Notes')
})

test('[REQ-04.11] every failure reason has a translated message in every language', () => {
  const reasons: ReasonCode[] = ['timeout', 'login_required', 'not_found', 'forbidden', 'unsupported', 'network', 'too_large', 'no_text',
    'llm_unavailable', 'llm_failed', 'token_cap', 'no_vision', 'no_transcript', 'cancelled', 'internal']
  for (const l of LOCALES) for (const r of reasons) {
    const s = (DICTS[l] as Record<string, string>)['reason.' + r]
    assert.ok(s && !s.startsWith('reason.'), l + ' misses reason ' + r)
  }
  assert.equal(translate('en', 'reason.http', { code: 503 }), 'the site answered with error 503')
})

test('[REQ-09.2] every framework has a one-sentence description in every language', () => {
  for (const l of LOCALES) for (const f of ['auto', 'cornell', 'outline', 'mindmap', 'charting', 'sentence', 'boxing', 'zettelkasten']) {
    const s = (DICTS[l] as Record<string, string>)['fw.' + f + '.desc']
    assert.ok(s && s.length > 20, l + ' ' + f)
  }
})
