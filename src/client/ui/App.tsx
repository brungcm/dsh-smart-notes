/** Root of the plugin page: top tabs (Notes, Tips), views, editor, toasts; follows the DSH locale live (REQ-08.3). */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { DEFAULT_SETTINGS, type ModelCatalog, type Settings } from '../../shared/types.ts'
import { call, hostVersion } from '../api.ts'
import { makeT } from '../i18n/index.ts'
import { live } from '../live.ts'
import { pickUiLocale, uiLocaleToIntl } from '../logic/langs.ts'
function unwrap(result:any) {
  if (!result?.ok) throw new Error('DSH RPC failed')
  return result.value
}
import { Board } from './Board.tsx'
import { SnContext, type EditorRequest, type MainView, type Nav, type Sn, type Toast } from './context.tsx'
import { Detail } from './Detail.tsx'
import { Editor } from './Editor.tsx'
import { GraphView } from './Graph.tsx'
import { Archive, ArrowLeft, Ico, Lightbulb, NotebookPen, Settings as SettingsIcon, Trash, Waypoints } from './icons.tsx'
import { Button, IconButton, Segmented, Toaster, useMedia } from './kit.tsx'
import { SettingsView } from './Settings.tsx'
import { TipsView } from './Tips.tsx'

declare const __SN_VERSION__: string
const CLIENT_VERSION = typeof __SN_VERSION__ === 'string' ? __SN_VERSION__ : 'dev'
const NAV_KEY = 'dsh-smart-notes.nav'

/* eslint-disable @typescript-eslint/no-explicit-any */
export function useDshLocale(ctx: any): string {
  const subscribe = useCallback((l: () => void) => {
    try { const off = ctx?.locale?.subscribe?.(l); return typeof off === 'function' ? off : () => undefined } catch { return () => undefined }
  }, [ctx])
  const get = useCallback(() => {
    try { return String(ctx?.locale?.getLocale?.()?.active ?? document.documentElement.lang ?? 'en') } catch { return 'en' }
  }, [ctx])
  return useSyncExternalStore(subscribe, get, get)
}

function readNav(): Nav {
  try {
    const v = JSON.parse(sessionStorage.getItem(NAV_KEY) ?? 'null')
    if (v && (v.tab === 'notes' || v.tab === 'tips')) return { tab: v.tab, view: ['notes', 'archive', 'trash', 'graph', 'settings'].includes(v.view) ? v.view : 'notes', noteId: typeof v.noteId === 'string' ? v.noteId : null }
  } catch { /* ignore */ }
  return { tab: 'notes', view: 'notes', noteId: null }
}

export function NotesApp({ ctx }: { ctx: any }) {
  const dshLocale = useDshLocale(ctx)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const locale = pickUiLocale(settings.languageRule === 'auto' ? dshLocale : settings.languageRule)
  const t = useMemo(() => makeT(locale), [locale])
  const intl = uiLocaleToIntl(locale)
  const [nav, setNav] = useState<Nav>(readNav)
  const [editor, setEditor] = useState<EditorRequest | null>(null)
  const [models, setModels] = useState<ModelCatalog | null>(null)
  const [labels, setLabels] = useState<string[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [outdated, setOutdated] = useState(false)
  const snap = useSyncExternalStore(live.subscribe, live.getSnapshot)
  const isNarrow = useMedia('(max-width: 599px)')
  const seq = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => live.acquire(), [])
  useEffect(() => { try { sessionStorage.setItem(NAV_KEY, JSON.stringify(nav)) } catch { /* ignore */ } }, [nav])
  const refreshLabels = useCallback(() => { call('labels.list', {}).then(setLabels).catch(() => undefined) }, [])
  useEffect(() => {
    call('settings.get', {}).then(setSettings).catch(() => undefined)
    call('models.list', {}).then(setModels).catch(() => undefined)
    refreshLabels()
    hostVersion().then((v) => setOutdated(v === null || (CLIENT_VERSION !== 'dev' && v !== CLIENT_VERSION))).catch(() => undefined)
  }, [refreshLabels])
  useEffect(() => { refreshLabels() }, [snap.listRev, refreshLabels])

  const toast = useCallback((text: string, action?: Toast['action']) => {
    const id = ++seq.current
    setToasts((ts) => [...ts.slice(-2), { id, text, action }])
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), action ? 7000 : 4000)
  }, [])
  const go = useCallback((next: Partial<Nav>) => {
    voiceIntent.current = null
    setNav((n) => ({ ...n, ...next }))
    scroller.current?.scrollTo({ top: 0 })
  }, [])

  const [voiceApi, setVoiceApi] = useState<Sn['voiceApi']>(null)
  const [dictation,setDictation] = useState(false)
  useEffect(() => {
    let rev = 0
    const probe = async () => {
      const n = ++rev
      const api = (window as any).__dshLiveVoice
      if (!api?.noteMode || api.enabled === false || ![api.start,api.stop,api.active,api.Panel].every(x=>typeof x==='function')) {
        setVoiceApi(null); return
      }
      let enabled = true
      try {
        const r = await fetch(new URL('api/live-voice/config',document.baseURI),{cache:'no-store',signal:AbortSignal.timeout(3500)})
        if (r.ok) {
          const info = await r.json()
          enabled = info.enabled !== false && info.noteMode !== false && info.selected !== null
        } else if ([401,403,404].includes(r.status)) enabled = false
      } catch { /* start exige confirmação noteMode do host antes de transmitir turnos */ }
      if (n === rev && api === (window as any).__dshLiveVoice) setVoiceApi(enabled ? api : null)
    }
    void probe()
    const timer = setInterval(()=>{ if (!document.hidden) void probe() }, 5000)
    window.addEventListener('focus',probe)
    window.addEventListener('dsh-live-voice-change',probe)
    return () => { rev++; clearInterval(timer); window.removeEventListener('focus',probe); window.removeEventListener('dsh-live-voice-change',probe) }
  }, [])
  useEffect(()=>{
    let disposed = false
    const scope = ctx.inject(['remote.speech'],(c:any)=>{
      let active = true
      const check = async () => {
        try {
          const catalog = unwrap(await c.remote.speech.catalog())
          const enabled = c.slots.entries('plugins.bundle.activation').some((e:any)=>e.key==='@deepseek-ai/dsh-experimental-voice-input-bundle')
          if (active && !disposed) setDictation(enabled && catalog.providers.some((p:any)=>p.id===catalog.selection.providerId && p.preparation.phase==='ready'))
        } catch { if (active && !disposed) setDictation(false) }
      }
      void check()
      window.addEventListener('focus',check)
      return ()=>{ active=false; window.removeEventListener('focus',check); if (!disposed) setDictation(false) }
    })
    return ()=>{ disposed=true; scope?.dispose?.() }
  },[ctx])
  const voiceIntent = useRef<string | null>(null)
  const sn: Sn = {
    voiceIntent, voiceApi, dictation, sessions:{
      create: async input => unwrap(await ctx.remote.session.create(input)),
      prompt: async input => unwrap(await ctx.remote.session.prompt(input)),
      list: async input => unwrap(await ctx.remote.session.list(input)),
    },
    openSession: id => ctx.uiWorkspace.openSession(id),
    t, locale, intl, dshLocale, nav, go,
    openNote: (id) => { setEditor(null); go({ tab: 'notes', noteId: id, view: nav.view === 'graph' || nav.view === 'settings' ? 'notes' : nav.view }) },
    edit: (req) => setEditor({ ...req, key: ++seq.current }),
    settings, setSettings, models, labels, refreshLabels, toast, isNarrow,
  }

  const setView = (view: MainView) => go({ tab: 'notes', view: nav.view === view && view !== 'notes' ? 'notes' : view, noteId: null })
  const unread = snap.unreadTips

  let content: JSX.Element
  if (nav.tab === 'tips') content = <TipsView />
  else if (nav.noteId) content = <Detail key={nav.noteId} id={nav.noteId} />
  else if (nav.view === 'graph') content = <GraphView />
  else if (nav.view === 'settings') content = <SettingsView />
  else content = <Board key={nav.view} view={nav.view} />

  return (
    <SnContext.Provider value={sn}>
      <div className="sn-root sn-app" lang={intl}>
        <div className="sn-app__scroll" ref={scroller}>
          <div className="sn-app__inner">
            {outdated && <p className="sn-banner sn-banner--warn" role="status">{t('version.outdated')}</p>}
            <header className="sn-top">
              <Segmented size="lg" label={t('tab.sections')} value={nav.tab} onChange={(tab) => go({ tab, noteId: tab === 'notes' ? nav.noteId : null })}
                options={[
                  { value: 'notes', label: t('tab.notes'), icon: NotebookPen },
                  { value: 'tips', label: t('tab.tips'), icon: Lightbulb, badge: unread, title: unread ? t('tab.tipsUnread', { n: unread }) : undefined },
                ]} />
              {unread > 0 && <span className="sn-sr" aria-live="polite">{t('tab.tipsUnread', { n: unread })}</span>}
              <nav className="sn-top__views" aria-label={t('view.board')}>
                <IconButton label={t('view.graph')} icon={Waypoints} pressed={nav.tab === 'notes' && nav.view === 'graph' && !nav.noteId} onClick={() => setView('graph')} />
                <IconButton label={t('view.archive')} icon={Archive} pressed={nav.tab === 'notes' && nav.view === 'archive' && !nav.noteId} onClick={() => setView('archive')} />
                <IconButton label={t('view.trash')} icon={Trash} pressed={nav.tab === 'notes' && nav.view === 'trash' && !nav.noteId} onClick={() => setView('trash')} />
                <IconButton label={t('view.settings')} icon={SettingsIcon} pressed={nav.tab === 'notes' && nav.view === 'settings' && !nav.noteId} onClick={() => setView('settings')} />
              </nav>
            </header>
            {nav.tab === 'notes' && !nav.noteId && (nav.view === 'archive' || nav.view === 'trash') && (
              <div className="sn-pagehead">
                <div className="sn-h1">{nav.view === 'archive' ? t('view.archive') : t('view.trash')}</div>
                <Button variant="ghost" icon={ArrowLeft} onClick={() => go({ view: 'notes' })}>{t('view.backToNotes')}</Button>
              </div>
            )}
            <main className="sn-content">{content}</main>
          </div>
        </div>
        {editor && <Editor key={editor.key} req={editor} onClose={() => { setEditor(null); refreshLabels() }} />}
        <Toaster toasts={toasts} dismiss={(id) => setToasts((ts) => ts.filter((x) => x.id !== id))} closeLabel={t('common.close')} />
      </div>
    </SnContext.Provider>
  )
}

export function NavIcon({ size }: { size: number }) {
  return <Ico icon={NotebookPen} size={size >= 16 ? 16 : 14} />
}
