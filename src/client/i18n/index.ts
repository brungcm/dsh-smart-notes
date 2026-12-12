/** Dictionaries of the 8 DSH UI languages (REQ-08.1) and the translate function. */
import en, { type Key } from './en.ts'
import zh from './zh.ts'
import ja from './ja.ts'
import es from './es.ts'
import fr from './fr.ts'
import de from './de.ts'
import ru from './ru.ts'
import pt from './pt.ts'
import type { UiLocale } from '../logic/langs.ts'

export type { Key }
export type Dict = Record<Key, string>
export const DICTS: Record<UiLocale, Dict> = { en, zh, ja, es, fr, de, ru, pt }
export const NS = 'smart-notes'

export type Vars = Record<string, string | number>
export type T = (key: Key, vars?: Vars) => string

export function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m))
}

/** Missing keys fall back to English, then to the key itself (REQ-08.2). */
export function translate(locale: UiLocale, key: Key, vars?: Vars): string {
  const s = DICTS[locale]?.[key] ?? en[key] ?? key
  return interpolate(s, vars)
}

export function makeT(locale: UiLocale): T {
  return (key, vars) => translate(locale, key, vars)
}
