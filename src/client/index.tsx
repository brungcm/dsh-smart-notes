/**
 * dsh-smart-notes, Client half: registers the "Smart notes" item in the left sidebar (sidebar.panellist) and the page in
 * the main slot with the same key (REQ-01.1, 01.2), the 8 locale dictionaries (REQ-08.1–08.3) and the stylesheet.
 */
import css from './styles.css'
import { DICTS, NS } from './i18n/index.ts'
import { NavIcon, NotesApp } from './ui/App.tsx'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ctx = any
const ID = 'smart-notes'

export const inject = ['slots', 'locale', 'remote', 'remote.session', 'uiWorkspace']

export function apply(ctx: Ctx): void {
  ctx.effect(() => {
    const el = document.createElement('style')
    el.dataset.plugin = 'dsh-smart-notes'
    el.textContent = css
    document.head.appendChild(el)
    return () => el.remove()
  }, 'smart-notes: stylesheet')
  ctx.effect(() => ctx.locale.register(NS, DICTS), 'smart-notes: dictionaries')
  const t = ctx.locale.bind ? ctx.locale.bind(NS) : (k: string) => DICTS.en[k as keyof typeof DICTS.en] ?? k
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: ID, locale: NS }, () => <NotesApp ctx={ctx} />))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
    { name: 'sidebar.panellist', id: ID, order: 17, locale: NS, label: () => t('nav.label') },
    ({ size }: { size?: number }) => <NavIcon size={size ?? 16} />))
}
