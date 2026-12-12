/** Summary language list and the REQ-08.4 preset. Pure (Intl only). */

/** About 100 BCP 47 tags offered for summaries (REQ-08.5). */
export const SUMMARY_LANGS: string[] = [
  'en', 'en-GB', 'pt-BR', 'pt-PT', 'es', 'es-419', 'fr', 'de', 'it', 'nl', 'zh-CN', 'zh-TW', 'ja', 'ko', 'ru', 'uk', 'pl', 'cs', 'sk', 'sl',
  'hr', 'sr', 'bs', 'bg', 'mk', 'ro', 'hu', 'el', 'tr', 'ar', 'he', 'fa', 'ur', 'hi', 'bn', 'pa', 'gu', 'mr', 'ta', 'te',
  'kn', 'ml', 'si', 'ne', 'th', 'vi', 'id', 'ms', 'fil', 'sw', 'am', 'yo', 'ig', 'ha', 'zu', 'xh', 'af', 'so', 'sv', 'da',
  'nb', 'nn', 'fi', 'is', 'et', 'lv', 'lt', 'ga', 'cy', 'gd', 'eu', 'ca', 'gl', 'sq', 'hy', 'ka', 'az', 'kk', 'uz', 'ky',
  'tg', 'mn', 'km', 'lo', 'my', 'ps', 'ku', 'mt', 'lb', 'be', 'eo', 'la', 'jv', 'su', 'mi', 'haw', 'yue', 'tl', 'or', 'as',
]

/** UI locales shipped by DSH (research/dsh-api.md §e.2). */
export const UI_LOCALES = ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt'] as const
export type UiLocale = (typeof UI_LOCALES)[number]

/** Maps the DSH active locale ('zh', 'zh-CN', 'pt', 'pt-BR', 'en-US', 'ko') to one of our dictionaries, else English (REQ-08.1, 08.2). */
export function pickUiLocale(active: string | null | undefined): UiLocale {
  const base = String(active ?? '').toLowerCase().split(/[-_]/)[0]
  return (UI_LOCALES as readonly string[]).includes(base) ? (base as UiLocale) : 'en'
}

/** Summary language that matches a UI locale. */
export function uiLocaleToSummaryLang(l: UiLocale): string {
  return l === 'zh' ? 'zh-CN' : l === 'pt' ? 'pt-BR' : l
}

/** Canonical BCP 47 locale used by Intl and the document for each UI dictionary. */
export function uiLocaleToIntl(l: UiLocale | string): string {
  const base = String(l).toLowerCase().split(/[-_]/)[0]
  return base === 'zh' ? 'zh-CN' : base === 'pt' ? 'pt-BR' : base
}

export const MIN_DETECT_CHARS = 20

/**
 * REQ-08.4: the language of the text the user typed (objective first, else body, at least 20 characters),
 * else the DSH interface language, else English. A fixed settings rule (not 'auto') wins.
 */
export function presetSummaryLang(o: { objective: string; body: string; uiLocale: string | null; rule: string; detect: (text: string) => string | null }): string {
  if (o.rule && o.rule !== 'auto') return o.rule
  for (const text of [o.objective, o.body]) {
    const s = (text ?? '').trim()
    if (s.length >= MIN_DETECT_CHARS) {
      let tag: string | null = null
      try { tag = o.detect(s) } catch { tag = null }
      if (tag) return normalizeTag(tag)
    }
  }
  if (o.uiLocale) {
    const base = String(o.uiLocale).toLowerCase().split(/[-_]/)[0]
    if ((UI_LOCALES as readonly string[]).includes(base)) return uiLocaleToSummaryLang(base as UiLocale)
  }
  return 'en'
}

/** Prefer the regional tags of our list for bare pt/zh. */
export function normalizeTag(tag: string): string {
  const t = tag.trim()
  if (/^pt$/i.test(t)) return 'pt-BR'
  if (/^zh$/i.test(t) || /^zh-hans/i.test(t) || /^cmn/i.test(t)) return 'zh-CN'
  if (/^zh-hant/i.test(t)) return 'zh-TW'
  return t
}

/** Name of a language in the UI locale (falls back to the tag). */
export function languageName(tag: string, uiLocale: string): string {
  try {
    const dn = new Intl.DisplayNames([uiLocale], { type: 'language' })
    const n = dn.of(tag)
    if (n && n !== tag) return n.charAt(0).toLocaleUpperCase(uiLocale) + n.slice(1)
  } catch { /* ignore */ }
  return tag
}

/** Options for the picker sorted by display name, keeping the current value even if not in the list. */
export function languageOptions(uiLocale: string, current?: string | null): { tag: string; name: string }[] {
  const tags = [...SUMMARY_LANGS]
  if (current && !tags.includes(current)) tags.push(current)
  const coll = (() => { try { return new Intl.Collator(uiLocale) } catch { return new Intl.Collator('en') } })()
  return tags.map((tag) => ({ tag, name: languageName(tag, uiLocale) })).sort((a, b) => coll.compare(a.name, b.name))
}
