/**
 * Language detection for typed text and sources (REQ-08.4, REQ-08.6). Browser- and Node-safe (franc-min is pure ESM).
 * franc-min returns ISO 639-3 codes; we map them to the shortest BCP 47 tag (ISO 639-1 when it exists,
 * otherwise the ISO 639-3 code, which is itself a valid BCP 47 language subtag).
 */
import { franc } from 'franc-min'

export const MIN_DETECT_CHARS = 20

const ISO3_TO_BCP47: Record<string, string> = {
  eng: 'en', spa: 'es', por: 'pt', fra: 'fr', deu: 'de', ita: 'it', nld: 'nl', pol: 'pl', ron: 'ro', ces: 'cs',
  hun: 'hu', swe: 'sv', tur: 'tr', ind: 'id', zlm: 'ms', vie: 'vi', jav: 'jv', sun: 'su', tgl: 'tl', ceb: 'ceb',
  swh: 'sw', hau: 'ha', yor: 'yo', ibo: 'ig', zul: 'zu', kin: 'rw', run: 'rn', nya: 'ny', som: 'so', lin: 'ln',
  plt: 'mg', fuv: 'ff', bos: 'bs', hrv: 'hr', srp: 'sr', ckb: 'ckb', uzn: 'uz', azj: 'az', ilo: 'ilo', mad: 'mad',
  hms: 'hms', hnj: 'hnj', qug: 'qu', zyb: 'za',
  rus: 'ru', ukr: 'uk', bel: 'be', bul: 'bg', kaz: 'kk', koi: 'koi',
  arb: 'ar', urd: 'ur', pes: 'fa', pbu: 'ps', skr: 'skr',
  hin: 'hi', mar: 'mr', mai: 'mai', bho: 'bho', npi: 'ne', mag: 'mag', ben: 'bn', tel: 'te', tam: 'ta', guj: 'gu',
  kan: 'kn', mal: 'ml', pan: 'pa', sin: 'si', mya: 'my', amh: 'am', tha: 'th', ell: 'el',
  cmn: 'zh', jpn: 'ja', kor: 'ko',
}

/** Map one ISO 639-3 code to BCP 47; unknown codes are returned unchanged (valid 3-letter subtags). */
export function iso3ToBcp47(code: string): string {
  return ISO3_TO_BCP47[code] ?? code
}

/** Detected BCP 47 language of text, or null when the text is shorter than 20 characters or undetermined. */
export function detectLang(text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim()
  if (t.length < MIN_DETECT_CHARS) return null
  const code = franc(t.slice(0, 4000), { minLength: MIN_DETECT_CHARS })
  if (!code || code === 'und') return null
  return iso3ToBcp47(code)
}

/** English display name of a BCP 47 tag ('pt-BR' -> 'Brazilian Portuguese'); falls back to the tag. */
export function languageName(tag: string, displayLocale = 'en'): string {
  try {
    const n = new Intl.DisplayNames([displayLocale], { type: 'language' }).of(tag)
    if (n && n !== tag) return n
  } catch { /* invalid tag */ }
  return tag
}
