/** Small accessible primitives: buttons, segmented control, select, switch, chips, modal, confirm dialog, popover, toasts. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { NoteStatus, ReasonCode, SourceStatus } from '../../shared/types.ts'
import type { Key, T } from '../i18n/index.ts'
import { ChevronDown, CircleCheck, CircleX, Hourglass, Ico, LoaderCircle, X, type IconType } from './icons.tsx'
import type { Toast } from './context.tsx'

export function cx(...a: (string | false | null | undefined)[]): string { return a.filter(Boolean).join(' ') }

export function IconButton({ label, icon, onClick, pressed, size = 'md', className, disabled, tone, buttonRef, expanded, haspopup, small }: {
  label: string; icon: IconType; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; pressed?: boolean; size?: 'sm' | 'md' | 'lg'; className?: string
  disabled?: boolean; tone?: 'danger'; buttonRef?: RefObject<HTMLButtonElement | null>; expanded?: boolean; haspopup?: 'menu' | 'dialog' | 'listbox'; small?: boolean
}) {
  return (
    <button type="button" ref={buttonRef as RefObject<HTMLButtonElement>} className={cx('sn-iconbtn', 'sn-iconbtn--' + size, tone === 'danger' && 'sn-iconbtn--danger', className)}
      aria-label={label} title={label} aria-pressed={pressed} aria-expanded={expanded} aria-haspopup={haspopup} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick?.(e) }}>
      <Ico icon={icon} size={small ? 14 : 16} />
    </button>
  )
}

export function Button({ children, variant = 'soft', icon, onClick, disabled, type = 'button', className, buttonRef, title, size }: {
  children: ReactNode; variant?: 'primary' | 'soft' | 'ghost' | 'danger' | 'quiet'; icon?: IconType; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean
  type?: 'button' | 'submit'; className?: string; buttonRef?: RefObject<HTMLButtonElement | null>; title?: string; size?: 'sm'
}) {
  return (
    <button type={type} ref={buttonRef as RefObject<HTMLButtonElement>} title={title} className={cx('sn-btn', 'sn-btn--' + variant, size === 'sm' && 'sn-btn--sm', className)} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick?.(e) }}>
      {icon && <Ico icon={icon} size={size === 'sm' ? 14 : 16} />}<span className="sn-btn__label">{children}</span>
    </button>
  )
}

export function Segmented<V extends string>({ label, value, options, onChange, size }: {
  label: string; value: V; options: { value: V; label: string; icon?: IconType; badge?: number; title?: string }[]; onChange: (v: V) => void; size?: 'lg'
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const j = (i + d + options.length) % options.length
    refs.current[j]?.focus(); onChange(options[j].value)
  }
  return (
    <div className={cx('sn-seg', size === 'lg' && 'sn-seg--lg')} role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} title={o.title}
          ref={(el) => { refs.current[i] = el }} className="sn-seg__opt" onClick={() => onChange(o.value)} onKeyDown={(e) => onKey(e, i)}>
          {o.icon && <Ico icon={o.icon} size={16} />}<span>{o.label}</span>
          {o.badge ? <span className="sn-count" aria-hidden>{o.badge > 99 ? '99+' : o.badge}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, children, htmlFor, inline }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; inline?: boolean }) {
  return (
    <div className={cx('sn-field', inline && 'sn-field--inline')}>
      <label className="sn-field__label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <div className="sn-field__hint">{hint}</div> : null}
    </div>
  )
}

export function Select({ id, value, onChange, children, label, className }: { id?: string; value: string; onChange: (v: string) => void; children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={cx('sn-select', className)}>
      <select id={id} value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>{children}</select>
      <Ico icon={ChevronDown} size={14} className="sn-select__chev" />
    </div>
  )
}

export function Switch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string }) {
  return (
    <button type="button" id={id} role="switch" aria-checked={checked} aria-label={label} className="sn-switch" onClick={(e) => { e.stopPropagation(); onChange(!checked) }}>
      <span className="sn-switch__knob" />
    </button>
  )
}

export function Chip({ children, pressed, onClick, icon, title }: { children: ReactNode; pressed?: boolean; onClick?: () => void; icon?: IconType; title?: string }) {
  if (!onClick) return <span className="sn-chip" title={title}>{icon && <Ico icon={icon} size={14} />}<span>{children}</span></span>
  return (
    <button type="button" className="sn-chip sn-chip--btn" aria-pressed={pressed} title={title} onClick={(e) => { e.stopPropagation(); onClick() }}>
      {icon && <Ico icon={icon} size={14} />}<span>{children}</span>
    </button>
  )
}

export function reasonText(t: T, reason: ReasonCode | string | null): string {
  if (!reason) return ''
  const m = /^http_(\d+)$/.exec(reason)
  if (m) return t('reason.http', { code: m[1] })
  const key = ('reason.' + reason) as Key
  const s = t(key)
  return s === key ? reason : s
}

const STATUS_ICON: Partial<Record<NoteStatus | SourceStatus, IconType>> = {
  queued: Hourglass, pending: Hourglass, reading: LoaderCircle, summarizing: LoaderCircle, ready: CircleCheck, failed: CircleX, held: Hourglass,
}

/** One processing status per note (REQ-04.10), failure and hold show their reason (REQ-04.11, NFR-24). */
export function StatusChip({ t, status, reason, source }: { t: T; status: NoteStatus | SourceStatus; reason: ReasonCode | null; source?: boolean }) {
  if (status === 'idle') return null
  const label = source ? t(('source.' + status) as Key) : t(('status.' + status) as Key)
  const r = (status === 'failed' || status === 'held') && reason ? reasonText(t, reason) : ''
  const icon = STATUS_ICON[status]
  const spin = status === 'reading' || status === 'summarizing'
  return (
    <span className={cx('sn-status', 'sn-status--' + status)} title={r ? t('status.withReason', { status: label, reason: r }) : label}>
      {icon && <Ico icon={icon} size={14} className={spin ? 'sn-spin' : undefined} />}
      <span className="sn-status__text">{r ? t('status.withReason', { status: label, reason: r }) : label}</span>
    </span>
  )
}

/* ---------------- focus helpers, modal, confirm ---------------- */

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])'

function trapTab(e: KeyboardEvent | globalThis.KeyboardEvent, root: HTMLElement | null): void {
  if (e.key !== 'Tab' || !root) return
  const els = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
  if (!els.length) { e.preventDefault(); return }
  const first = els[0], last = els[els.length - 1]
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}

/** Stack of open layers so Esc closes only the top one. */
const layers: number[] = []
let layerSeq = 0
function useLayer(open: boolean): () => boolean {
  const id = useRef(0)
  useEffect(() => {
    if (!open) return
    id.current = ++layerSeq
    layers.push(id.current)
    return () => { const i = layers.indexOf(id.current); if (i >= 0) layers.splice(i, 1) }
  }, [open])
  return useCallback(() => layers[layers.length - 1] === id.current, [])
}

export function Portal({ children }: { children: ReactNode }) {
  const [el] = useState(() => { const d = document.createElement('div'); d.className = 'sn-root sn-portal'; return d })
  useLayoutEffect(() => { document.body.appendChild(el); return () => { el.remove() } }, [el])
  return createPortal(children, el)
}

export function Modal({ open, onClose, label, labelledBy, children, size = 'md', className, initialFocus }: {
  open: boolean; onClose: () => void; label?: string; labelledBy?: string; children: ReactNode; size?: 'sm' | 'md' | 'lg'; className?: string
  initialFocus?: RefObject<HTMLElement | null>
}) {
  const ref = useRef<HTMLDivElement>(null)
  const isTop = useLayer(open)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const raf = requestAnimationFrame(() => {
      const target = initialFocus?.current ?? ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE)
      target?.focus()
    })
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isTop()) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current() }
      else trapTab(e, ref.current)
    }
    document.addEventListener('keydown', onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      if (prev && document.contains(prev)) prev.focus()
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null
  return (
    <Portal>
      <div className="sn-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div ref={ref} role="dialog" aria-modal="true" aria-label={label} aria-labelledby={labelledBy} className={cx('sn-modal', 'sn-modal--' + size, className)}>
          {children}
        </div>
      </div>
    </Portal>
  )
}

export function ConfirmDialog({ open, title, text, confirmLabel, cancelLabel, danger, onConfirm, onCancel }: {
  open: boolean; title: string; text: string; confirmLabel: string; cancelLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void
}) {
  const id = useId()
  const okRef = useRef<HTMLButtonElement>(null)
  return (
    <Modal open={open} onClose={onCancel} labelledBy={id + 't'} size="sm" className="sn-confirm" initialFocus={okRef}>
      <div className="sn-confirm__body">
        <div className="sn-h3" id={id + 't'}>{title}</div>
        <p className="sn-muted">{text}</p>
      </div>
      <div className="sn-confirm__actions">
        <Button variant="ghost" onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} buttonRef={okRef}>{confirmLabel}</Button>
      </div>
    </Modal>
  )
}

/** Anchored popover (portal to body), Esc and outside click close, focus moves in and back. */
export function Popover({ anchor, open, onClose, label, children, align = 'start', className, role = 'dialog' }: {
  anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; label: string; children: ReactNode; align?: 'start' | 'end'; className?: string
  role?: 'dialog' | 'menu' | 'listbox'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const isTop = useLayer(open)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const a = anchor.current?.getBoundingClientRect(); const p = ref.current
      if (!a || !p) return
      const w = p.offsetWidth, h = p.offsetHeight, vw = window.innerWidth, vh = window.innerHeight
      let left = align === 'end' ? a.right - w : a.left
      left = Math.max(8, Math.min(left, vw - w - 8))
      let top = a.bottom + 6
      if (top + h > vh - 8 && a.top - h - 6 > 8) top = a.top - h - 6
      setStyle({ position: 'fixed', left, top: Math.max(8, top) })
    }
    place()
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open, anchor, align])
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const raf = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus() ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus())
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isTop()) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current() }
      else if (e.key === 'Tab' && ref.current && !ref.current.contains(document.activeElement)) closeRef.current()
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return
      closeRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown, true)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onDown, true)
      if (prev && document.contains(prev) && ref.current?.contains(document.activeElement)) prev.focus()
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null
  return (
    <Portal>
      <div ref={ref} role={role} aria-label={label} className={cx('sn-popover', className)} style={style} onClick={(e) => e.stopPropagation()}>{children}</div>
    </Portal>
  )
}

/* ---------------- toasts ---------------- */
export function Toaster({ toasts, dismiss, closeLabel }: { toasts: Toast[]; dismiss: (id: number) => void; closeLabel: string }) {
  return (
    <div className="sn-toasts" role="status" aria-live="polite">
      {toasts.map((tt) => (
        <div key={tt.id} className="sn-toast">
          <span>{tt.text}</span>
          {tt.action && <button type="button" className="sn-toast__action" onClick={() => { tt.action?.run(); dismiss(tt.id) }}>{tt.action.label}</button>}
          <IconButton label={closeLabel} icon={X} size="sm" small onClick={() => dismiss(tt.id)} className="sn-toast__close" />
        </div>
      ))}
    </div>
  )
}

/** Tracks a media query (viewport width rules of NFR-02 / editor full screen). */
export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia(query); const on = () => setM(mq.matches)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return m
}

export function useViewportWidth(): number {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => { const on = () => setW(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  return w
}

export function Spinner({ label }: { label: string }) {
  return <span className="sn-loading" role="status"><Ico icon={LoaderCircle} size={16} className="sn-spin" /><span>{label}</span></span>
}

export function Empty({ icon, title, text, action }: { icon: IconType; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="sn-empty">
      <div className="sn-empty__icon"><Ico icon={icon} size={16} /></div>
      <div className="sn-empty__title">{title}</div>
      {text && <p className="sn-empty__text">{text}</p>}
      {action}
    </div>
  )
}
