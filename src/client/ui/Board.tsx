/** Notes board: search, filters, composer, pinned group, masonry, Archive and Trash views (REQ-01, REQ-02). */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { NoteCard as Card, NoteColor, SourceKind } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { call } from '../api.ts'
import { live } from '../live.ts'
import { filterCards, groupCards } from '../logic/board.ts'
import { useSn } from './context.tsx'
import { Archive, Ico, Inbox, KIND_ICON, ListChecks, NotebookPen, Paperclip, Plus, Search, Tag, Trash, X } from './icons.tsx'
import { Button, Chip, ConfirmDialog, Empty, IconButton, Popover, Spinner, cx } from './kit.tsx'
import { Masonry } from './Masonry.tsx'
import { NoteCard, type CardActions } from './NoteCard.tsx'

const KINDS: SourceKind[] = ['youtube', 'x', 'instagram', 'article', 'web', 'file']

export function Board({ view }: { view: 'notes' | 'archive' | 'trash' }) {
  const sn = useSn()
  const { t } = sn
  const [cards, setCards] = useState<Card[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [qSent, setQSent] = useState('')
  const [kinds, setKinds] = useState<SourceKind[]>([])
  const [labels, setLabels] = useState<string[]>([])
  const [confirm, setConfirm] = useState<{ card: Card; kind: 'trash' | 'purge' } | null>(null)
  const liveSnap = useSyncExternalStore(live.subscribe, live.getSnapshot)
  const seq = useRef(0)

  useEffect(() => { const h = setTimeout(() => setQSent(q.trim()), 150); return () => clearTimeout(h) }, [q])

  const load = useCallback(async () => {
    const my = ++seq.current
    try {
      const list = await call('notes.list', { view, ...(qSent ? { q: qSent } : {}), ...(kinds.length ? { kinds } : {}), ...(labels.length ? { labels } : {}) })
      if (my === seq.current) { setCards(list); setError(null) }
    } catch (e) {
      if (my === seq.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [view, qSent, kinds, labels])

  useEffect(() => { void load() }, [load, liveSnap.listRev])

  // Live statuses override the fetched ones until the next refetch (REQ-04.10).
  const shown = useMemo(() => {
    const list = (cards ?? []).map((c) => {
      const s = liveSnap.statuses[c.id]
      return s && (s.status !== c.status || s.statusReason !== c.statusReason) ? { ...c, status: s.status, statusReason: s.statusReason } : c
    })
    return filterCards(list, { kinds, labels, q: qSent }, false)
  }, [cards, liveSnap.statuses, kinds, labels, qSent])
  const groups = useMemo(() => groupCards(shown, view), [shown, view])

  const patchLocal = (id: string, patch: Partial<Card>) => setCards((cs) => cs && cs.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const removeLocal = (id: string) => setCards((cs) => cs && cs.filter((c) => c.id !== id))
  const fail = (e: unknown) => sn.toast(t('common.error', { message: e instanceof Error ? e.message : String(e) }))

  const actions: CardActions = {
    pin: (c) => { patchLocal(c.id, { pinned: !c.pinned, updatedAt: new Date().toISOString() }); call('notes.update', { id: c.id, patch: { pinned: !c.pinned } }).catch(fail).finally(() => live.touchList()) },
    color: (c, color: NoteColor) => { patchLocal(c.id, { color }); call('notes.update', { id: c.id, patch: { color } }).catch(fail).finally(() => live.touchList()) },
    archive: (c) => {
      const archived = view !== 'archive'
      removeLocal(c.id)
      call('notes.archive', { id: c.id, archived }).then(() => {
        sn.toast(archived ? t('toast.archived') : t('toast.unarchived'), { label: t('toast.undo'), run: () => { call('notes.archive', { id: c.id, archived: !archived }).then(() => live.touchList()).catch(fail) } })
      }).catch(fail).finally(() => live.touchList())
    },
    trash: (c) => setConfirm({ card: c, kind: 'trash' }),
    restore: (c) => { removeLocal(c.id); call('notes.restore', { id: c.id }).then(() => sn.toast(t('toast.restored'))).catch(fail).finally(() => live.touchList()) },
    purge: (c) => setConfirm({ card: c, kind: 'purge' }),
  }

  const doConfirm = () => {
    if (!confirm) return
    const { card, kind } = confirm
    setConfirm(null)
    removeLocal(card.id)
    if (kind === 'trash') call('notes.trash', { id: card.id }).then(() => sn.toast(t('toast.trashed'), { label: t('toast.undo'), run: () => { call('notes.restore', { id: card.id }).then(() => live.touchList()).catch(fail) } })).catch(fail).finally(() => live.touchList())
    else call('notes.purge', { id: card.id }).then(() => sn.toast(t('toast.purged'))).catch(fail).finally(() => live.touchList())
  }

  const filtering = qSent !== '' || kinds.length > 0 || labels.length > 0
  const open = (c: Card) => sn.openNote(c.id)
  const renderCard = (c: Card) => <NoteCard card={c} view={view} actions={actions} onOpen={open} />

  return (
    <div className="sn-board">
      <div className="sn-board__tools">
        <div className="sn-search">
          <Ico icon={Search} size={16} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('board.searchPlaceholder')} aria-label={t('board.search')} dir="auto"
            onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') } }} />
          {q && <IconButton label={t('board.clearSearch')} icon={X} size="sm" onClick={() => setQ('')} />}
        </div>
        <div className="sn-filters" role="group" aria-label={t('board.filters')}>
          {KINDS.map((k) => (
            <Chip key={k} icon={KIND_ICON[k]} pressed={kinds.includes(k)} onClick={() => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]))}>
              {t(('kind.' + k) as Key)}
            </Chip>
          ))}
          <LabelFilter selected={labels} onChange={setLabels} />
          {(kinds.length > 0 || labels.length > 0) && <Button variant="quiet" size="sm" icon={X} onClick={() => { setKinds([]); setLabels([]) }}>{t('board.clearFilters')}</Button>}
        </div>
      </div>

      {view === 'notes' && <Composer />}
      {view === 'trash' && <p className="sn-banner"><Ico icon={Trash} size={16} /><span>{t('board.trash.note')}</span></p>}

      {error && !cards ? (
        <Empty icon={Inbox} title={t('board.loadFailed')} text={error} action={<Button onClick={() => void load()}>{t('common.retry')}</Button>} />
      ) : !cards ? (
        <div className="sn-center"><Spinner label={t('common.loading')} /></div>
      ) : shown.length === 0 ? (
        filtering ? <Empty icon={Search} title={t('board.noMatch.title')} text={t('board.noMatch.text')} />
          : view === 'archive' ? <Empty icon={Archive} title={t('board.archive.empty')} text={t('board.archive.emptyText')} />
            : view === 'trash' ? <Empty icon={Trash} title={t('board.trash.empty')} />
              : <Empty icon={NotebookPen} title={t('board.empty.title')} text={t('board.empty.text')}
                action={<Button variant="primary" icon={Plus} onClick={() => sn.edit({ id: null })}>{t('board.empty.action')}</Button>} />
      ) : (
        <>
          {groups.pinned.length > 0 && (
            <section className="sn-group" aria-label={t('board.pinned')}>
              <div className="sn-group__title">{t('board.pinned')}</div>
              <Masonry items={groups.pinned} render={renderCard} />
            </section>
          )}
          <section className="sn-group" aria-label={groups.pinned.length ? t('board.others') : t('tab.notes')}>
            {groups.pinned.length > 0 && groups.others.length > 0 && <div className="sn-group__title">{t('board.others')}</div>}
            <Masonry items={groups.others} render={renderCard} />
          </section>
        </>
      )}

      <ConfirmDialog open={!!confirm} danger
        title={confirm?.kind === 'purge' ? t('editor.confirmPurge.title') : t('editor.confirmDelete.title')}
        text={confirm?.kind === 'purge' ? t('editor.confirmPurge.text') : t('editor.confirmDelete.text')}
        confirmLabel={confirm?.kind === 'purge' ? t('editor.confirmPurge.action') : t('editor.confirmDelete.action')}
        cancelLabel={t('common.cancel')} onConfirm={doConfirm} onCancel={() => setConfirm(null)} />
    </div>
  )
}

/** "Take a note" (REQ-02.1, NFR-03): one activation opens the editor focused on the body; pasting a link there creates the source. */
function Composer() {
  const sn = useSn()
  const { t } = sn
  return (
    <div className="sn-composer">
      <button type="button" className="sn-composer__open" onClick={() => sn.edit({ id: null })}>
        <span className="sn-composer__title">{t('board.take')}</span>
        <span className="sn-composer__hint">{t('board.takeHint')}</span>
      </button>
      <div className="sn-composer__tools">
        <IconButton label={t('board.newChecklist')} icon={ListChecks} onClick={() => sn.edit({ id: null, checklist: true })} />
        <IconButton label={t('board.newWithFile')} icon={Paperclip} onClick={() => sn.edit({ id: null, pickFile: true })} />
      </div>
    </div>
  )
}

function LabelFilter({ selected, onChange }: { selected: string[]; onChange: (v: string[]) => void }) {
  const sn = useSn()
  const { t } = sn
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  if (sn.labels.length === 0 && selected.length === 0) return null
  return (
    <>
      <button type="button" ref={ref} className={cx('sn-chip sn-chip--btn')} aria-pressed={selected.length > 0} aria-expanded={open} aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}>
        <Ico icon={Tag} size={14} /><span>{t('board.filterLabel')}{selected.length ? ' · ' + selected.length : ''}</span>
      </button>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} label={t('board.filterLabel')} className="sn-menu">
        {sn.labels.map((l) => (
          <label key={l} className="sn-menu__check">
            <input type="checkbox" checked={selected.includes(l)} onChange={() => onChange(selected.includes(l) ? selected.filter((x) => x !== l) : [...selected, l])} />
            <span dir="auto">{l}</span>
          </label>
        ))}
      </Popover>
    </>
  )
}
