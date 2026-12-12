/** Live updates over SSE (events of types.ts): note statuses, unread tips, list changes. One EventSource per page. */
import type { NoteStatus, ReasonCode } from '../shared/types.ts'
import { apiUrl } from './api.ts'

export interface LiveStatus { status: NoteStatus; statusReason: ReasonCode | null; updatedAt: string | null }
export interface LiveSnapshot { connected: boolean; unreadTips: number; statuses: Record<string, LiveStatus>; listRev: number; noteRev: Record<string, number> }

let snap: LiveSnapshot = { connected: false, unreadTips: 0, statuses: {}, listRev: 0, noteRev: {} }
const listeners = new Set<() => void>()
let es: EventSource | null = null
let users = 0
let listTimer: ReturnType<typeof setTimeout> | null = null

function emit(next: LiveSnapshot): void { snap = next; for (const l of [...listeners]) l() }
function parse(e: Event): any { try { return JSON.parse((e as MessageEvent).data) } catch { return null } }

/** Coalesces bursts of list changes into one refetch. */
function bumpList(): void {
  if (listTimer) return
  listTimer = setTimeout(() => { listTimer = null; emit({ ...snap, listRev: snap.listRev + 1 }) }, 120)
}

function open(): void {
  if (es || typeof EventSource === 'undefined') return
  try { es = new EventSource(apiUrl('events')) } catch { es = null; return }
  es.addEventListener('open', () => emit({ ...snap, connected: true }))
  es.addEventListener('error', () => emit({ ...snap, connected: false }))
  es.addEventListener('hello', (e) => {
    const d = parse(e); if (!d) return
    const statuses: Record<string, LiveStatus> = {}
    for (const s of Array.isArray(d.statuses) ? d.statuses : []) statuses[s.id] = { status: s.status, statusReason: s.statusReason ?? null, updatedAt: null }
    emit({ ...snap, connected: true, unreadTips: Number(d.unreadTips) || 0, statuses })
    bumpList()
  })
  es.addEventListener('note', (e) => {
    const d = parse(e); if (!d || typeof d.id !== 'string') return
    emit({ ...snap, statuses: { ...snap.statuses, [d.id]: { status: d.status, statusReason: d.statusReason ?? null, updatedAt: d.updatedAt ?? null } },
      noteRev: { ...snap.noteRev, [d.id]: (snap.noteRev[d.id] ?? 0) + 1 } })
    bumpList()
  })
  es.addEventListener('tips', (e) => { const d = parse(e); if (d) emit({ ...snap, unreadTips: Number(d.unread) || 0 }) })
  es.addEventListener('notes', () => bumpList())
}

function close(): void {
  if (es) { es.close(); es = null }
  if (listTimer) { clearTimeout(listTimer); listTimer = null }
}

export const live = {
  getSnapshot: (): LiveSnapshot => snap,
  subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l) } },
  /** Ref-counted connection: the page opens it while mounted. */
  acquire(): () => void { users++; open(); let done = false; return () => { if (done) return; done = true; users--; if (users <= 0) { users = 0; close() } } },
  setUnread(n: number): void { if (n !== snap.unreadTips) emit({ ...snap, unreadTips: Math.max(0, n) }) },
  /** Local refresh request (after our own mutations). */
  touchList(): void { bumpList() },
}
