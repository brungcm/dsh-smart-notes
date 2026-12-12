/** Board ordering and filters (REQ-01.6, REQ-02.7, REQ-02.8). Pure. */
import type { NoteCard, SourceKind } from '../../shared/types.ts'

/** Pinned notes first, then the others by last modification, newest first (REQ-01.6). Stable for equal dates. */
export function sortCards<T extends Pick<NoteCard, 'pinned' | 'updatedAt'>>(cards: T[]): T[] {
  return cards
    .map((c, i) => ({ c, i, t: Date.parse(c.updatedAt) || 0 }))
    .sort((a, b) => (a.c.pinned === b.c.pinned ? b.t - a.t || a.i - b.i : a.c.pinned ? -1 : 1))
    .map((x) => x.c)
}

/** Lower case without accents (REQ-02.7). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export interface CardFilter { q?: string; kinds?: SourceKind[]; labels?: string[] }

/**
 * Every selected filter must match (REQ-02.8): the note holds every selected source type and every selected label.
 * The query is matched locally on title, excerpt and labels for instant feedback; the Host search also covers
 * extracted content and summaries.
 */
export function matchesFilter(c: Pick<NoteCard, 'title' | 'excerpt' | 'labels' | 'kinds'>, f: CardFilter, localQuery = true): boolean {
  for (const k of f.kinds ?? []) if (!c.kinds.includes(k)) return false
  for (const l of f.labels ?? []) if (!c.labels.includes(l)) return false
  const q = localQuery ? fold((f.q ?? '').trim()) : ''
  if (q) {
    const hay = fold(c.title + '\n' + c.excerpt + '\n' + c.labels.join(' '))
    for (const word of q.split(/\s+/)) if (!hay.includes(word)) return false
  }
  return true
}

export function filterCards<T extends Pick<NoteCard, 'title' | 'excerpt' | 'labels' | 'kinds'>>(cards: T[], f: CardFilter, localQuery = true): T[] {
  return cards.filter((c) => matchesFilter(c, f, localQuery))
}

/** Splits the board into the pinned group and the others (REQ-02.4); archive and trash have no pinned group. */
export function groupCards<T extends Pick<NoteCard, 'pinned' | 'updatedAt'>>(cards: T[], view: 'notes' | 'archive' | 'trash'): { pinned: T[]; others: T[] } {
  if (view !== 'notes') return { pinned: [], others: sortByDate(cards) }
  const sorted = sortCards(cards)
  return { pinned: sorted.filter((c) => c.pinned), others: sorted.filter((c) => !c.pinned) }
}

function sortByDate<T extends Pick<NoteCard, 'updatedAt'>>(cards: T[]): T[] {
  return cards.map((c, i) => ({ c, i, t: Date.parse(c.updatedAt) || 0 })).sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.c)
}
