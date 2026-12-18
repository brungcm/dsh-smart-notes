/** Note detail page (REQ-13.1 order, REQ-13.2 links in new tabs, REQ-13.3 export, REQ-06.8 regenerate, REQ-10.1/10.5/10.10, REQ-11.11). */
import { createRef, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { Chart } from 'chart.js'
import { FRAMEWORKS, type Framework, type Length, type ModelRef, type Note, type NoteContent, type Relation, type Tip } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { ApiError, call, mediaUrl } from '../api.ts'
import { live } from '../live.ts'
import { buildExportHtml, exportFileName } from '../logic/exportHtml.ts'
import { languageOptions } from '../logic/langs.ts'
import { formatDate } from '../logic/time.ts'
import { parseBody } from '../logic/wikilinks.ts'
import { useSn } from './context.tsx'
import { ModelSelect } from './Editor.tsx'
import { Archive, ArchiveX, ArrowLeft, Download, Ico, Inbox, KIND_ICON, Pencil, Pin, PinOff, RefreshCw, Square, SquareCheck, Trash, X } from './icons.tsx'
import { Button, ConfirmDialog, Empty, Field, IconButton, Popover, Segmented, Select, Spinner, StatusChip, cx, reasonText } from './kit.tsx'
import { Carousel, SourcePreview, Transcript, langName, type PlayerHandle } from './Player.tsx'
import { BusContext, SummaryBlocks, resolveColor, type DetailBus } from './SummaryView.tsx'
import { translationText } from '../translation-catalog.ts'
import { Voice } from './Voice.tsx'
import { TipCard } from './Tips.tsx'

function ReadableSummary({ id, summary }: { id: string; summary: NonNullable<Note['summary']> }) {
  const { locale, intl, settings, toast } = useSn()
  const text = translationText(locale)
  const [translated, show] = useState<typeof summary | null>(null)
  const [busy, setBusy] = useState(false)
  async function toggle() {
    if (translated) return show(null)
    setBusy(true)
    try { show(await call('notes.translateSummary', { id, lang: settings.languageRule === 'auto' ? intl : settings.languageRule })) }
    catch { toast(text.error) }
    finally { setBusy(false) }
  }
  return <>
    <Button variant="ghost" onClick={toggle} disabled={busy}>{busy ? text.translating : translated ? text.original : text.translate}</Button>
    <SummaryBlocks summary={translated ?? summary} />
  </>
}

export function Detail({ id }: { id: string }) {
  const sn = useSn()
  const { t } = sn
  const [note, setNote] = useState<Note | null>(null)
  const [error, setError] = useState<{ code: string; text: string } | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [content, setContent] = useState<NoteContent[]>([])
  const [relations, setRelations] = useState<Relation[]>([])
  const [tips, setTips] = useState<Tip[]>([])
  const [confirm, setConfirm] = useState(false)
  const [exporting, setExporting] = useState(false)
  const liveSnap = useSyncExternalStore(live.subscribe, live.getSnapshot)
  const rev = liveSnap.noteRev[id] ?? 0
  const rootRef = useRef<HTMLDivElement>(null)

  const loadAll = useCallback(async () => {
    try {
      const n = await call('notes.get', { id })
      setNote(n); setError(null)
      const [c, r, tp] = await Promise.all([
        call('notes.content', { id }).catch(() => [] as NoteContent[]),
        call('relations.list', { id }).catch(() => [] as Relation[]),
        call('tips.list', { noteId: id }).catch(() => [] as Tip[]),
      ])
      setContent(c); setLoaded(true); setRelations(r); setTips(tp)
    } catch (e) {
      setError({ code: e instanceof ApiError ? e.code : 'internal', text: e instanceof Error ? e.message : String(e) })
    }
  }, [id])
  useEffect(() => { setNote(null); void loadAll() }, [loadAll])
  useEffect(() => { if (rev) void loadAll() }, [rev]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { rootRef.current?.closest('.sn-app__scroll')?.scrollTo({ top: 0 }) }, [id])

  // Players per source (seek targets) and carousels per source (media citations).
  const players = useMemo(() => new Map<string, RefObject<PlayerHandle>>(), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const carousels = useMemo(() => new Map<string, RefObject<{ show(i: number): void }>>(), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const playerRef = (sid: string) => { let r = players.get(sid); if (!r) { r = createRef<PlayerHandle>() as RefObject<PlayerHandle>; players.set(sid, r) } return r }
  const carouselRef = (sid: string) => { let r = carousels.get(sid); if (!r) { r = createRef<{ show(i: number): void }>() as RefObject<{ show(i: number): void }>; carousels.set(sid, r) } return r }
  const charts = useMemo(() => new Map<number, Chart>(), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const ytSource = (sid: string | null) => note?.sources.find((s) => (sid ? s.id === sid : true) && s.embed?.provider === 'youtube') ?? null
  const bus: DetailBus = {
    sources: note?.sources ?? [],
    canSeek: (sid) => !!ytSource(sid),
    seek: (sid, ms) => { const s = ytSource(sid); if (s) players.get(s.id)?.current?.seek(ms) },
    showMedia: (sid, i) => { const s = note?.sources.find((x) => (sid ? x.id === sid : x.media.length > 1)); if (s) carousels.get(s.id)?.current?.show(i) },
    charts,
  }

  if (error && !note) {
    return (
      <div className="sn-detail">
        <div className="sn-detail__bar"><Button variant="ghost" icon={ArrowLeft} onClick={() => sn.go({ noteId: null })}>{t('detail.back')}</Button></div>
        <Empty icon={Inbox} title={error.code === 'not_found' ? t('detail.notFound') : t('detail.loadFailed')} text={error.code === 'not_found' ? undefined : error.text}
          action={error.code === 'not_found' ? undefined : <Button onClick={() => void loadAll()}>{t('common.retry')}</Button>} />
      </div>
    )
  }
  if (!note) return <div className="sn-detail"><div className="sn-center"><Spinner label={t('common.loading')} /></div></div>

  const s = note.summary
  const status = liveSnap.statuses[id]?.status ?? note.status
  const reason = liveSnap.statuses[id]?.statusReason ?? note.statusReason
  const title = note.title.trim() || t('card.untitled')
  const kinds = [...new Set(note.sources.map((x) => x.kind))]
  const langs = [...new Set(note.sources.map((x) => x.lang).filter((x): x is string => !!x))]
  const archived = !!note.archivedAt
  const fail = (e: unknown) => sn.toast(t('common.error', { message: e instanceof Error ? e.message : String(e) }))

  const doExport = async () => {
    setExporting(true)
    try {
      const root = rootRef.current as HTMLElement
      const tokens: Record<string, string> = {}
      for (const k of ['--sn-ground', '--sn-surface', '--sn-surface-2', '--sn-ink', '--sn-ink-2', '--sn-ink-3', '--sn-accent', '--sn-accent-soft', '--sn-accent-ink', '--sn-on-accent', '--sn-line', '--sn-line-strong']) {
        tokens[k] = resolveColor(root, 'var(' + k + ')')
      }
      tokens['--sn-font'] = getComputedStyle(root).fontFamily
      const chartImgs: Record<number, string> = {}
      for (const [k, c] of charts) { try { chartImgs[k] = c.toBase64Image('image/png', 1) } catch { /* table fallback */ } }
      const refs = new Set<string>()
      for (const x of note.sources) {
        if (x.thumbnail?.startsWith('file?sha=')) refs.add(x.thumbnail)
        for (const m of x.media) { if (m.kind === 'image' && m.sha) refs.add('file?sha=' + m.sha); else if (m.posterSha) refs.add('file?sha=' + m.posterSha) }
      }
      const images: Record<string, string> = {}
      for (const r of [...refs].slice(0, 24)) { const d = await toDataUrl(mediaUrl(r)); if (d) images[r] = d }
      const html = buildExportHtml({ t, intl: sn.intl, note, content, relations, tips, tokens, charts: chartImgs, images, generatedAt: new Date().toISOString() })
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url; a.download = exportFileName(title); document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      sn.toast(t('toast.exported'))
    } catch (e) { fail(e) } finally { setExporting(false) }
  }

  const agentRel = relations.filter((r) => r.origin !== 'backlink')
  const backlinks = relations.filter((r) => r.origin === 'backlink')
  const hasSegments = content.some((c) => c.extract?.segments?.length) || note.sources.some((x) => x.media.some((m) => m.transcript?.length))

  return (
    <BusContext.Provider value={bus}>
      <div className="sn-detail" ref={rootRef}>
        <div className="sn-detail__bar">
          <Button variant="ghost" icon={ArrowLeft} onClick={() => sn.go({ noteId: null })}>{t('detail.back')}</Button>
          <div className="sn-detail__actions">
            <Button icon={Pencil} onClick={() => sn.edit({ id })}>{t('detail.edit')}</Button>
            <RegenerateButton note={note} onDone={(n) => { setNote(n); live.touchList() }} />
            <Button icon={Download} onClick={() => void doExport()} disabled={exporting}>{exporting ? t('detail.exporting') : t('detail.export')}</Button>
            <IconButton label={note.pinned ? t('card.unpin') : t('card.pin')} icon={note.pinned ? PinOff : Pin} pressed={note.pinned}
              onClick={() => call('notes.update', { id, patch: { pinned: !note.pinned } }).then((n) => { setNote(n); live.touchList() }).catch(fail)} />
            <IconButton label={archived ? t('card.unarchive') : t('card.archive')} icon={archived ? ArchiveX : Archive}
              onClick={() => call('notes.archive', { id, archived: !archived }).then((n) => { setNote(n); sn.toast(archived ? t('toast.unarchived') : t('toast.archived')); live.touchList() }).catch(fail)} />
            <IconButton label={t('card.delete')} icon={Trash} onClick={() => setConfirm(true)} />
          </div>
        </div>

        <header className={cx('sn-detail__header', 'sn-note--' + note.color)}>
          <div className="sn-detail__kinds">
            {kinds.map((k) => <span key={k} className="sn-pill"><Ico icon={KIND_ICON[k]} size={14} />{t(('kind.' + k) as Key)}</span>)}
            <StatusChip t={t} status={status} reason={reason} />
          </div>
          <h1 className="sn-h1" dir="auto">{title}</h1>
          <div className="sn-detail__meta">
            <span>{t('detail.created', { date: formatDate(note.createdAt, sn.intl) })}</span>
            <span>{t('detail.updated', { date: formatDate(note.updatedAt, sn.intl) })}</span>
            {langs.length > 0 && <span>{t('detail.languages', { list: langs.map((l) => langName(l, sn.intl)).join(', ') })}</span>}
          </div>
          {note.sources.length > 0 && (
            <ol className="sn-detail__sources">
              {note.sources.map((x) => (
                <li key={x.id}>
                  <Ico icon={KIND_ICON[x.kind]} size={14} />
                  {x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer" dir="auto">{x.title || x.url}</a> : <span dir="auto">{x.title || x.file?.name}</span>}
                </li>
              ))}
            </ol>
          )}
          {note.labels.length > 0 && <div className="sn-detail__labels">{note.labels.map((l) => <span key={l} className="sn-label" dir="auto">{l}</span>)}</div>}
          {(sn.voiceApi || sn.dictation) && loaded && note.id === id && <Voice saved={n => { setNote(n); live.touchList() }} key={id} note={note} content={content} />}
        </header>

        <div className={cx('sn-detail__cols', note.sources.length === 0 && !hasSegments && 'sn-detail__cols--single')}>
          <aside className="sn-detail__right">
            {note.sources.length > 0 && (
              <div className="sn-detail__previews">
                {note.sources.map((x, i) => (
                  <div key={x.id} className="sn-detail__source">
                    <SourcePreview source={x} index={i} total={note.sources.length} ref={playerRef(x.id)} />
                    {x.media.length >= 2 && <Carousel media={x.media} label={t('detail.mediaList')} ref={carouselRef(x.id)} />}
                  </div>
                ))}
              </div>
            )}
            <ContentSection note={note} content={content} seek={(sid, ms) => bus.seek(sid, ms)} canSeek={bus.canSeek} />
          </aside>

          <div className="sn-detail__left">
            <div className="sn-detail__main">
              {s ? <ReadableSummary key={[id, s.createdAt, sn.settings.languageRule, sn.locale].join(":")} id={id} summary={s} /> : (
                <section className="sn-sec">
                  <h2 className="sn-h2">{t('detail.summary')}</h2>
                  {status === 'failed' ? (
                    <div className="sn-inline-row">
                      <p className="sn-text-err">{t('detail.failed', { reason: reasonText(t, reason) })}</p>
                      <Button icon={RefreshCw} onClick={() => call('sources.retry', { noteId: id }).then((n) => { setNote(n); live.touchList() }).catch(fail)}>{t('common.retry')}</Button>
                    </div>
                  ) : status === 'held' ? <p className="sn-muted">{t('detail.held', { reason: reasonText(t, reason) })}</p>
                    : <p className="sn-muted">{t('detail.notReady')}</p>}
                </section>
              )}

              <section className="sn-sec" aria-labelledby="sn-rel">
                <h2 className="sn-h2" id="sn-rel">{t('detail.related')}</h2>
                {agentRel.length === 0 ? <p className="sn-muted">{t('detail.relatedNone')}</p> : (
                  <ul className="sn-rows">
                    {agentRel.map((r) => (
                      <li key={r.otherId + r.origin} className="sn-row">
                        <div className="sn-row__text">
                          <button type="button" className="sn-linkbtn sn-row__title" onClick={() => sn.openNote(r.otherId)} dir="auto">{r.otherTitle || t('card.untitled')}</button>
                          <div className="sn-caption" dir="auto">{r.origin === 'link' ? t('detail.relationLink') : r.reason}</div>
                        </div>
                        {r.origin === 'agent' && (
                          <IconButton label={t('detail.rejectRelationOf', { title: r.otherTitle })} icon={X} size="sm"
                            onClick={() => call('relations.reject', { noteId: id, otherId: r.otherId }).then(() => { setRelations((rs) => rs.filter((x) => x !== r)); sn.toast(t('toast.relationRemoved')) }).catch(fail)} />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="sn-sec" aria-labelledby="sn-back">
                <h2 className="sn-h2" id="sn-back">{t('detail.backlinks')}</h2>
                {backlinks.length === 0 ? <p className="sn-muted">{t('detail.backlinksNone')}</p> : (
                  <ul className="sn-rows">
                    {backlinks.map((r) => (
                      <li key={r.otherId} className="sn-row"><button type="button" className="sn-linkbtn sn-row__title" onClick={() => sn.openNote(r.otherId)} dir="auto">{r.otherTitle || t('card.untitled')}</button></li>
                    ))}
                  </ul>
                )}
              </section>

              {(note.body.trim() || (note.checklist && note.checklist.length > 0)) && (
                <section className="sn-sec" aria-labelledby="sn-user">
                  <h2 className="sn-h2" id="sn-user">{t('detail.yourText')}</h2>
                  <UserText note={note} />
                </section>
              )}
            </div>
            <section className="sn-sec sn-detail__tips" aria-labelledby="sn-tips">
              <h2 className="sn-h2" id="sn-tips">{t('detail.tips')}</h2>
              {tips.length === 0 ? <p className="sn-muted">{t('detail.tipsNone')}</p> : (
                <div className="sn-tiplist">{tips.map((tp) => <TipCard key={tp.id} tip={tp} compact onChange={(nt) => setTips((ts) => ts.map((x) => (x.id === nt.id ? nt : x)))} />)}</div>
              )}
            </section>
          </div>
        </div>

        <ConfirmDialog open={confirm} danger title={t('editor.confirmDelete.title')} text={t('editor.confirmDelete.text')} confirmLabel={t('editor.confirmDelete.action')}
          cancelLabel={t('common.cancel')} onCancel={() => setConfirm(false)}
          onConfirm={() => { setConfirm(false); call('notes.trash', { id }).then(() => { sn.toast(t('toast.trashed')); live.touchList(); sn.go({ noteId: null }) }).catch(fail) }} />
      </div>
    </BusContext.Provider>
  )
}

async function toDataUrl(url: string | null): Promise<string | null> {
  if (!url) return null
  try {
    const r = await fetch(url, { credentials: 'same-origin' })
    if (!r.ok) return null
    const b = await r.blob()
    if (b.size > 4 * 1024 * 1024 || !/^image\//.test(b.type)) return null
    return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => res(null); fr.readAsDataURL(b) })
  } catch { return null }
}

function UserText({ note }: { note: Note }) {
  const sn = useSn()
  if (note.checklist) {
    return (
      <ul className="sn-checkview">
        {note.checklist.map((c) => <li key={c.id} className={cx(c.done && 'is-done')}><Ico icon={c.done ? SquareCheck : Square} size={16} /><span dir="auto">{c.text}</span></li>)}
      </ul>
    )
  }
  return (
    <div className="sn-usertext" dir="auto">
      {parseBody(note.body).map((p, i) => p.kind === 'text' ? <span key={i}>{p.text}</span>
        : p.kind === 'url' ? <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">{p.url}</a>
          : p.id ? <button key={i} type="button" className="sn-wikilink" onClick={() => sn.openNote(p.id as string)}>{p.title}</button>
            : <span key={i} className="sn-wikilink sn-wikilink--dead">{p.title}</span>)}
    </div>
  )
}

function ContentSection({ note, content, seek, canSeek }: { note: Note; content: NoteContent[]; seek: (sid: string, ms: number) => void; canSeek: (sid: string | null) => boolean }) {
  const sn = useSn()
  const { t } = sn
  const blocks = note.sources.map((src, i) => {
    const c = content.find((x) => x.sourceId === src.id)
    const e = c?.extract ?? null
    const name = (note.sources.length > 1 ? (i + 1) + '. ' : '') + (src.title || src.file?.name || src.url || '')
    const mediaT = src.media.map((m, k) => ({ m, k })).filter((x) => x.m.transcript && x.m.transcript.length)
    if (!e && !mediaT.length) return null
    return (
      <div key={src.id} className="sn-extract">
        {e?.segments && e.segments.length > 0 ? (
          <Transcript segments={e.segments} origin={src.transcriptOrigin} title={name} onSeek={canSeek(src.id) ? (ms) => seek(src.id, ms) : null} />
        ) : e?.pages && e.pages.length > 0 ? (
          <>
            <div className="sn-label-strong" dir="auto">{name}</div>
            <Pages pages={e.pages} />
          </>
        ) : e?.text ? (
          <>
            <div className="sn-label-strong" dir="auto">{name}</div>
            <LongText text={e.text} />
          </>
        ) : null}
        {mediaT.map(({ m, k }) => <Transcript key={k} segments={m.transcript ?? []} origin={m.transcriptOrigin} title={t('cite.media', { n: k + 1 })} onSeek={null} />)}
        {e?.truncated && <p className="sn-caption">{t('detail.truncated')}</p>}
      </div>
    )
  }).filter(Boolean)
  if (!note.sources.length) return null
  return (
    <section className="sn-sec sn-detail__content" aria-labelledby="sn-content">
      <h2 className="sn-h2" id="sn-content">{note.sources.some((s) => s.transcriptOrigin && s.transcriptOrigin !== 'missing') ? t('detail.transcript') : t('detail.content')}</h2>
      {blocks.length ? blocks : <p className="sn-muted">{t('detail.contentNone')}</p>}
    </section>
  )
}

function Pages({ pages }: { pages: { page: number; text: string; noText: boolean }[] }) {
  const { t } = useSn()
  const [all, setAll] = useState(false)
  const shown = all ? pages : pages.slice(0, 3)
  return (
    <div className="sn-pages">
      {shown.map((p) => (
        <div key={p.page} className="sn-page">
          <div className="sn-caption">{p.noText ? t('detail.pageNoText', { n: p.page }) : t('detail.page', { n: p.page })}</div>
          {!p.noText && <p dir="auto">{p.text.length > 1400 && !all ? p.text.slice(0, 1400) + '…' : p.text}</p>}
        </div>
      ))}
      {pages.length > 3 && <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>{all ? t('common.showLess') : t('common.showAll')}</Button>}
    </div>
  )
}

function LongText({ text }: { text: string }) {
  const { t } = useSn()
  const [all, setAll] = useState(false)
  const long = text.length > 1600
  return (
    <div>
      <p className="sn-plain" dir="auto">{long && !all ? text.slice(0, 1600) + '…' : text}</p>
      {long && <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>{all ? t('common.showLess') : t('common.showAll')}</Button>}
    </div>
  )
}

/** Regenerate with changed length, method, objective, language or model (REQ-06.8). */
function RegenerateButton({ note, onDone }: { note: Note; onDone: (n: Note) => void }) {
  const sn = useSn()
  const { t } = sn
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const [length, setLength] = useState<Length>(note.length)
  const [framework, setFramework] = useState<Framework>(note.framework)
  const [objective, setObjective] = useState(note.objective)
  const [lang, setLang] = useState(note.summaryLang)
  const [model, setModel] = useState<ModelRef | null>(note.model)
  useEffect(() => { if (open) { setLength(note.length); setFramework(note.framework); setObjective(note.objective); setLang(note.summaryLang); setModel(note.model) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const langs = useMemo(() => languageOptions(sn.intl, lang), [sn.intl, lang])
  const canRegen = note.sources.length > 0 || note.status !== 'idle'
  const go = async () => {
    setBusy(true)
    try { const n = await call('notes.regenerate', { id: note.id, patch: { length, framework, objective, summaryLang: lang, model } }); onDone(n); sn.toast(t('toast.regenerating')); setOpen(false) }
    catch (e) { sn.toast(t('common.error', { message: e instanceof Error ? e.message : String(e) })) } finally { setBusy(false) }
  }
  if (!canRegen) return null
  return (
    <>
      <Button icon={RefreshCw} buttonRef={ref} onClick={() => setOpen((o) => !o)}>{t('detail.regenerate')}</Button>
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} label={t('detail.regenerateTitle')} className="sn-regenpop" align="end">
        <div className="sn-h3">{t('detail.regenerateTitle')}</div>
        <p className="sn-caption">{t('detail.regenerateText')}</p>
        <Field label={t('editor.length')}>
          <Segmented label={t('editor.length')} value={length} onChange={setLength} options={(['short', 'medium', 'detailed'] as Length[]).map((l) => ({ value: l, label: t(('length.' + l) as Key) }))} />
        </Field>
        <Field label={t('editor.framework')} htmlFor="sn-rg-fw" hint={t(('fw.' + framework + '.desc') as Key)}>
          <Select id="sn-rg-fw" value={framework} onChange={(v) => setFramework(v as Framework)}>{FRAMEWORKS.map((f) => <option key={f} value={f}>{t(('fw.' + f) as Key)}</option>)}</Select>
        </Field>
        <Field label={t('editor.objective')} htmlFor="sn-rg-obj">
          <textarea id="sn-rg-obj" className="sn-input" rows={2} value={objective} placeholder={t('editor.objectivePlaceholder')} onChange={(e) => setObjective(e.target.value)} dir="auto" />
        </Field>
        <Field label={t('editor.language')} htmlFor="sn-rg-lang">
          <Select id="sn-rg-lang" value={lang} onChange={setLang}>{langs.map((l) => <option key={l.tag} value={l.tag}>{l.name}</option>)}</Select>
        </Field>
        <Field label={t('editor.model')} htmlFor="sn-rg-model"><ModelSelect id="sn-rg-model" value={model} onChange={setModel} /></Field>
        <div className="sn-popactions">
          <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" icon={RefreshCw} onClick={() => void go()} disabled={busy}>{busy ? t('detail.regenerating') : t('detail.regenerate')}</Button>
        </div>
      </Popover>
    </>
  )
}
