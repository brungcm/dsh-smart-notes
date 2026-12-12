/**
 * CJK-aware word counting (REQ-06.2, REQ-06.4). Browser- and Node-safe, no dependencies.
 *
 * Rule (documented in the spec traceability for REQ-06.4):
 * - Text in scripts that separate words with spaces (Latin, Cyrillic, Greek, Arabic, Hebrew, Hangul, Devanagari, ...)
 *   counts one word per whitespace-separated token that contains at least one letter or digit.
 * - Chinese Han characters, Japanese kana and the CJK iteration/prolonged-sound marks do not use spaces: every
 *   1.5 characters count as one word (an average Chinese/Japanese word is about 1.5 characters), so 80 words ~ 120 characters.
 * - Thai, Lao, Khmer and Myanmar also write without spaces: every 4 characters count as one word.
 * - Punctuation-only tokens do not count. The total is rounded to the nearest integer.
 */

const CJK_RE = /[\u3005-\u3007\u3021-\u3029\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f\u{20000}-\u{2fa1f}]/u
const CJK_RE_G = new RegExp(CJK_RE.source, 'gu')
const SEA_RE_G = /[\u0e00-\u0e7f\u0e80-\u0eff\u1780-\u17ff\u1000-\u109f]/gu
const HAS_WORD_CHAR = /[\p{L}\p{N}]/u

export const CJK_CHARS_PER_WORD = 1.5
export const SEA_CHARS_PER_WORD = 4

/** Number of words in text, CJK-aware (see the rule above). */
export function countWords(text: string | null | undefined): number {
  if (!text) return 0
  let cjk = 0
  let sea = 0
  const rest = text
    .replace(CJK_RE_G, () => { cjk++; return ' ' })
    .replace(SEA_RE_G, () => { sea++; return ' ' })
  let tokens = 0
  for (const t of rest.split(/\s+/)) if (t && HAS_WORD_CHAR.test(t)) tokens++
  return Math.round(tokens + cjk / CJK_CHARS_PER_WORD + sea / SEA_CHARS_PER_WORD)
}

/** True when the text is mostly written in a script without spaces (Chinese, Japanese, Thai, ...). */
export function isMostlyUnspaced(text: string): boolean {
  const cjk = (text.match(CJK_RE_G) ?? []).length + (text.match(SEA_RE_G) ?? []).length
  const letters = (text.match(/\p{L}/gu) ?? []).length
  return letters > 0 && cjk / letters > 0.5
}

/** True for BCP 47 tags of languages written without spaces between words. */
export function isUnspacedLang(tag: string | null | undefined): boolean {
  const base = (tag ?? '').toLowerCase().split(/[-_]/)[0]
  return ['zh', 'ja', 'th', 'lo', 'km', 'my', 'yue', 'cmn', 'jpn', 'tha'].includes(base)
}
