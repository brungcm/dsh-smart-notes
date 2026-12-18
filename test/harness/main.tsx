/**
 * Harness page: a fake DSH ctx (slots, locale, theme, effect) that loads the real client entry (src/client/index.tsx) with React from node_modules.
 * Query: ?lang=en|pt|zh|…  &theme=light|dark  &nav=<json Nav>  &empty=1  &click=<selector>|<selector>…  &rail=1
 */
import { createElement, useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import * as client from '../../src/client/index.tsx'

type Listener = () => void
const qs = new URLSearchParams(location.search)
if (qs.get('theme') === 'dark') document.body.setAttribute('data-ds-dark-theme', '')
if (qs.get('full') === '1') document.documentElement.classList.add('h-full')

// ---- fake locale service ----
const dicts = new Map<string, Record<string, Record<string, string>>>()
const localeListeners = new Set<Listener>()
let active = qs.get('lang') ?? 'en'
let revision = 0
const locale = {
  register(ns: string, d: Record<string, Record<string, string>>) { if (dicts.has(ns)) throw new Error('duplicate ' + ns); dicts.set(ns, d); revision++; localeListeners.forEach((l) => l()); return () => { dicts.delete(ns) } },
  bind: (ns: string) => (key: string) => dicts.get(ns)?.[active]?.[key] ?? dicts.get(ns)?.en?.[key] ?? key,
  getLocale: () => ({ active }),
  getSnapshot: () => ({ revision }),
  subscribe(l: Listener) { localeListeners.add(l); return () => { localeListeners.delete(l) } },
  set(next: string) { active = next; revision++; document.documentElement.lang = next; localeListeners.forEach((l) => l()) },
}
document.documentElement.lang = active

// ---- fake slots ----
type Reg = { meta: any; Comp: ComponentType<any> }
const registry: Reg[] = []
const slotListeners = new Set<Listener>()
const slots = {
  entries:()=> (window as any).official ? [{key:'@deepseek-ai/dsh-experimental-voice-input-bundle'}] : [],
  inject(_name: string, fn: () => unknown) { return fn() },
  register(meta: any, Comp: ComponentType<any>) { const r = { meta, Comp }; registry.push(r); slotListeners.forEach((l) => l()); return () => { registry.splice(registry.indexOf(r), 1) } },
}
const disposers: (() => void)[] = []
const ctx = {
  uiWorkspace:{openSession:(sid:string)=>{(window as any).opened=sid}},
  remote:{speech:{catalog:async()=>({ok:true,value:{providers:[{id:'p',preparation:{phase:'ready'}}],selection:{providerId:'p'}}})},session:{create:async()=>{const w=window as any;w.created=(w.created||0)+1;return {ok:w.fail!=='create',value:{sessionId:'fixture-session'}}}, prompt:async()=>{const w=window as any;w.prompted=(w.prompted||0)+1;return {ok:w.fail!=='prompt',value:{accepted:true}}}}},
  slots, locale,
  effect(fn: () => unknown) { const d = fn(); if (typeof d === 'function') disposers.push(d as () => void) },
  inject(_deps: string[], fn: (c: unknown) => unknown) { fn(ctx) },
  on() { return () => undefined },
  get(name: string) { return name === 'locale' ? locale : undefined },
}
;(window as any).__harness = { locale, setTheme: (dark: boolean) => dark ? document.body.setAttribute('data-ds-dark-theme', '') : document.body.removeAttribute('data-ds-dark-theme') }

async function boot() {
  await fetch('/harness/state?mode=' + (qs.get('empty') ? 'empty' : 'full'))
  try { sessionStorage.removeItem('dsh-smart-notes.nav') } catch { /* ignore */ }
  const nav = qs.get('nav')
  if (nav) sessionStorage.setItem('dsh-smart-notes.nav', nav)
  for (const service of ['remote', 'remote.session', 'uiWorkspace']) {
    if (!client.inject.includes(service)) throw new Error('Missing client injection: ' + service)
  }
  client.apply(ctx)
  createRoot(document.getElementById('root') as HTMLElement).render(createElement(Shell))
  const clicks = (qs.get('click') ?? '').split('|').filter(Boolean)
  for (const sel of clicks) {
    await new Promise((r) => setTimeout(r, 700))
    const [s, idx] = sel.split('@')
    const el = document.querySelectorAll<HTMLElement>(s)[Number(idx ?? 0)]
    el?.click(); el?.focus?.()
  }
}

function Shell() {
  useSyncExternalStore((l) => { slotListeners.add(l); localeListeners.add(l); return () => { slotListeners.delete(l); localeListeners.delete(l) } }, () => registry.length + ':' + revision)
  const [sel, setSel] = useState('smart-notes')
  const items = registry.filter((r) => r.meta.name === 'sidebar.panellist')
  const main = registry.find((r) => r.meta.name === 'main' && r.meta.key === sel)
  const rail = qs.get('rail') === '1' || window.innerWidth < 600
  useEffect(() => { document.title = 'Smart notes harness' }, [])
  return createElement('div', { className: 'h-shell' + (rail ? ' h-rail' : '') },
    !rail && createElement('aside', { className: 'h-side' },
      createElement('div', { className: 'h-side__title' }, 'DSH'),
      createElement('button', { className: 'h-side__row', type: 'button' }, 'Chats'),
      items.map((r) => createElement('button', { key: r.meta.id, type: 'button', className: 'h-side__row' + (sel === r.meta.id ? ' is-on' : ''), onClick: () => setSel(r.meta.id) },
        createElement('span', { 'aria-hidden': true, className: 'h-side__icon' }, createElement(r.Comp, { size: 16, active: sel === r.meta.id })), r.meta.label()))),
    createElement('main', { className: 'h-main' }, main ? createElement(main.Comp, {}) : null))
}

void boot()
