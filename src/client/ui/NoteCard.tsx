/** One note card (REQ-01.4, 01.5, 02.4, 02.6, 02.9, 02.10, 02.12). */
import { useRef, useState } from 'react'
import { NOTE_COLORS, type NoteCard as Card, type NoteColor } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { mediaUrl } from '../api.ts'
import { Mic } from 'lucide-react'
import { messages } from './Voice.tsx'
import { useSn } from './context.tsx'
import { Archive, ArchiveX, Check, Ico, KIND_ICON, Palette, Pin, PinOff, RotateCcw, Square, SquareCheck, Trash } from './icons.tsx'
import { IconButton, Popover, StatusChip, cx } from './kit.tsx'

export interface CardActions {
  pin(c: Card): void
  color(c: Card, color: NoteColor): void
  archive(c: Card): void
  trash(c: Card): void
  restore(c: Card): void
  purge(c: Card): void
}

export function NoteCard({ card, view, actions, onOpen }: { card: Card; view: 'notes' | 'archive' | 'trash'; actions: CardActions; onOpen: (c: Card) => void }) {
  const { t } = useSn()
  const thumb = mediaUrl(card.thumbnail)
  const [imgOk, setImgOk] = useState(true)
  const sn = useSn()
  const title = card.title.trim() || t('card.untitled')
  const kinds = [...new Set(card.kinds)]
  return (
    <article className={cx('sn-card', 'sn-note--' + card.color, card.pinned && 'sn-card--pinned')} aria-label={title}
      onClick={() => onOpen(card)}>
      {thumb && imgOk && (
        <div className="sn-card__thumb"><img src={thumb} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setImgOk(false)} /></div>
      )}
      <div className="sn-card__body">
        <h3 className="sn-card__title">
          <button type="button" className="sn-card__open" onClick={(e) => { e.stopPropagation(); onOpen(card) }} aria-label={t('card.open', { title })}>
            <span dir="auto" className={cx(!card.title.trim() && 'sn-untitled')}>{title}</span>
          </button>
        </h3>
        {card.checklist && card.checklist.length > 0 ? (
          <ul className="sn-card__check">
            {card.checklist.slice(0, 5).map((it) => (
              <li key={it.id} className={cx(it.done && 'is-done')}><Ico icon={it.done ? SquareCheck : Square} size={14} /><span dir="auto">{it.text}</span></li>
            ))}
            {card.checklist.length > 5 && <li className="sn-card__more">{t('card.moreItems', { n: card.checklist.length - 5 })}</li>}
          </ul>
        ) : card.excerpt ? <p className="sn-card__excerpt" dir="auto">{card.excerpt}</p> : null}
      </div>
      {(kinds.length > 0 || card.labels.length > 0 || card.status !== 'idle') && (
        <div className="sn-card__meta">
          {kinds.length > 0 && (
            <span className="sn-card__kinds" role="img" aria-label={t('card.sources', { list: kinds.map((k) => t(('kind.' + k) as Key)).join(', ') })}>
              {kinds.map((k) => <span key={k} title={t(('kind.' + k) as Key)}><Ico icon={KIND_ICON[k]} size={14} /></span>)}
            </span>
          )}
          <StatusChip t={t} status={card.status} reason={card.statusReason} />
          {card.labels.map((l) => <span key={l} className="sn-label" dir="auto">{l}</span>)}
        </div>
      )}
      <div className="sn-card__actions" onClick={(e) => e.stopPropagation()}>
        {view === 'trash' ? (
          <>
            <IconButton label={t('card.restore')} icon={RotateCcw} size="sm" onClick={() => actions.restore(card)} />
            <IconButton label={t('card.deleteForever')} icon={Trash} size="sm" tone="danger" onClick={() => actions.purge(card)} />
          </>
        ) : (
          <>
            <ColorButton value={card.color} onPick={(c) => actions.color(card, c)} />
            {(sn.voiceApi || sn.dictation) && <IconButton className="sn-card__voice" label={sn.voiceApi ? messages[sn.locale][0] : sn.locale==='pt'?'Ditado no DSH':'DSH dictation'} icon={Mic} size="sm"
              onClick={() => { sn.go({noteId:card.id}); sn.voiceIntent.current = card.id }} />}
            <IconButton label={view === 'archive' ? t('card.unarchive') : t('card.archive')} icon={view === 'archive' ? ArchiveX : Archive} size="sm" onClick={() => actions.archive(card)} />
            <IconButton label={t('card.delete')} icon={Trash} size="sm" onClick={() => actions.trash(card)} />
          </>
        )}
      </div>
      {view === 'notes' && (
        <IconButton className="sn-card__pin" label={card.pinned ? t('card.unpin') : t('card.pin')} icon={card.pinned ? PinOff : Pin} size="sm" pressed={card.pinned}
          onClick={() => actions.pin(card)} />
      )}
    </article>
  )
}

export function ColorButton({ value, onPick, size = 'sm' }: { value: NoteColor; onPick: (c: NoteColor) => void; size?: 'sm' | 'md' }) {
  const { t } = useSn()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <>
      <IconButton label={t('card.color')} icon={Palette} size={size} buttonRef={ref} expanded={open} haspopup="dialog" onClick={() => setOpen((o) => !o)} />
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} label={t('card.color')} className="sn-palette">
        {NOTE_COLORS.map((c) => (
          <button key={c} type="button" className={cx('sn-swatch', 'sn-note--' + c)} aria-label={t(('color.' + c) as Key)} title={t(('color.' + c) as Key)}
            aria-pressed={c === value} data-autofocus={c === value ? true : undefined} onClick={() => { onPick(c); setOpen(false) }}>
            {c === value && <Ico icon={Check} size={14} />}
          </button>
        ))}
      </Popover>
    </>
  )
}
