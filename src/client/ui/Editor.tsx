/** Note editor (REQ-02.1, 02.2, 02.5, 02.10, 02.13, REQ-03, REQ-04.12, 04.13, REQ-08.4, REQ-10.4, 10.11). Modal on desktop, full screen below 600 px. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import {
  FRAMEWORKS, MAX_SOURCES_PER_NOTE, type ChecklistItem, type DuplicateHit, type Framework, type Length, type ModelRef, type Note, type NoteColor, type NoteDraft, type Source,
} from '../../shared/types.ts'
import { classifyUrl, findUrls } from '../../shared/url.ts'
import { detectLang } from '../../shared/lang.ts'
import type { Key } from '../i18n/index.ts'
import { ApiError, call, upload } from '../api.ts'
import { live } from '../live.ts'
import { AUTOSAVE_MS, createDebouncer } from '../logic/debounce.ts'
import { ACCEPTED_LABEL, ACCEPT_ATTR, MAX_MB, checkFile } from '../logic/files.ts'
import { languageOptions, presetSummaryLang } from '../logic/langs.ts'
import { formatRelative } from '../logic/time.ts'
import { insertLink, openLinkQuery, toDisplay, toStored } from '../logic/wikilinks.ts'
import { useSn, type EditorRequest } from './context.tsx'
import {
  Archive, ClipboardPaste, Ico, KIND_ICON, ListChecks, Paperclip, Pin, PinOff, Plus, RefreshCw, Square, SquareCheck, Tag, Trash, X,
} from './icons.tsx'
import { Button, ConfirmDialog, Field, IconButton, Modal, Popover, Segmented, Select, StatusChip, cx, reasonText } from './kit.tsx'
import { ColorButton } from './NoteCard.tsx'

type Notice =
  | { kind: 'refused'; name: string; reason: 'type' | 'size' | 'empty' }
  | { kind: 'duplicate'; url: string; hit: DuplicateHit }
  | { kind: 'limit' }
  | { kind: 'notUrl' }
  | { kind: 'error'; text: string }
interface UploadRow { id: number; name: string; pct: number }

const newId = () => Math.random().toString(36).slice(2, 10)
export const modelKey = (m: ModelRef | null) => (m ? m.provider + '\u0001' + m.model : '')
export const parseModelKey = (k: string): ModelRef | null => { if (!k) return null; const [provider, model] = k.split('\u0001'); return provider && model ? { provider, model } : null }

export function Editor({ req, onClose }: { req: EditorRequest; onClose: () => void }) {
  const sn = useSn()
  const { t, settings } = sn
  const titleId = useId()
  const [loaded, setLoaded] = useState(req.id === null)
  const [note, setNote] = useState<Note | null>(null)
  const idRef = useRef<string | null>(req.id)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const linkMap = useRef<Record<string, string>>({})
  const [checklist, setChecklist] = useState<ChecklistItem[] | null>(req.checklist ? [] : null)
  const [color, setColor] = useState<NoteColor>('default')
  const [pinned, setPinned] = useState(false)
  const [labels, setLabels] = useState<string[]>([])
  const [objective, setObjective] = useState('')
  const [length, setLength] = useState<Length>(settings.defaultLength)
  const [framework, setFramework] = useState<Framework>(settings.defaultFramework)
  const [model, setModel] = useState<ModelRef | null>(settings.defaultModel)
  const [summaryLang, setSummaryLang] = useState('en')
  const langTouched = useRef(false)
  const [sources, setSources] = useState<Source[]>([])
  const [uploads, setUploads] = useState<UploadRow[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pasteFor, setPasteFor] = useState<string | null>(null)
  const [showSummary, setShowSummary] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const seenUrls = useRef(new Set<string>())
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const liveSnap = useSyncExternalStore(live.subscribe, live.getSnapshot)

  const notice = (n: Notice) => setNotices((ns) => [...ns.filter((x) => x.kind !== n.kind || n.kind === 'refused'), n].slice(-4))
  const dropNotice = (n: Notice) => setNotices((ns) => ns.filter((x) => x !== n))

  const applyNote = useCallback((n: Note, fields: boolean) => {
    setNote(n)
    setSources(n.sources)
    for (const s of n.sources) if (s.url) seenUrls.current.add(s.url)
    if (!fields) return
    const d = toDisplay(n.body)
    linkMap.current = d.map
    setTitle(n.title); setBody(d.text); setChecklist(n.checklist); setColor(n.color); setPinned(n.pinned); setLabels(n.labels)
    setObjective(n.objective); setLength(n.length); setFramework(n.framework); setModel(n.model); setSummaryLang(n.summaryLang)
    langTouched.current = true
    for (const u of findUrls(n.body)) seenUrls.current.add(u)
  }, [])

  // Load an existing note.
  useEffect(() => {
    if (!req.id) {
      setSummaryLang(presetSummaryLang({ objective: '', body: '', uiLocale: sn.dshLocale, rule: settings.languageRule, detect: safeDetect }))
      if (req.pickFile) setTimeout(() => fileRef.current?.click(), 50)
      return
    }
    let alive = true
    call('notes.get', { id: req.id }).then((n) => { if (alive) { applyNote(n, true); setShowSummary(n.sources.length > 0 || !!n.summary); setLoaded(true) } })
      .catch((e) => { if (alive) { notice({ kind: 'error', text: msg(e) }); setLoaded(true) } })
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Live source statuses: refresh the sources list only, never the fields being typed.
  const rev = idRef.current ? liveSnap.noteRev[idRef.current] ?? 0 : 0
  useEffect(() => {
    if (!rev || !idRef.current) return
    call('notes.get', { id: idRef.current }).then((n) => applyNote(n, false)).catch(() => undefined)
  }, [rev, applyNote])

  // REQ-08.4: preset the summary language from what the user typed until they pick one.
  useEffect(() => {
    if (langTouched.current) return
    setSummaryLang(presetSummaryLang({ objective, body: checklist ? checklist.map((i) => i.text).join('\n') : body, uiLocale: sn.dshLocale, rule: settings.languageRule, detect: safeDetect }))
  }, [objective, body, checklist, sn.dshLocale, settings.languageRule])

  const draft = (): NoteDraft => ({
    title, body: toStored(body, linkMap.current), checklist, color, pinned, labels, objective, length, framework, summaryLang, model,
  })
  const latest = useRef(draft)
  latest.current = draft

  const isEmpty = () => !title.trim() && !body.trim() && !(checklist && checklist.some((i) => i.text.trim())) && sources.length === 0 && !objective.trim()

  /** Serialized saves; the first save creates the note. */
  const save = useCallback((): Promise<string | null> => {
    const run = async (): Promise<string | null> => {
      const d = latest.current()
      try {
        setSaveState('saving')
        let n: Note
        if (!idRef.current) {
          if (!d.title?.trim() && !d.body?.trim() && !(d.checklist && d.checklist.some((i) => i.text.trim())) && !d.objective?.trim()) { setSaveState('idle'); return null }
          n = await call('notes.create', d)
          idRef.current = n.id
        } else {
          n = await call('notes.update', { id: idRef.current, patch: d })
        }
        setNote(n); setSources(n.sources)
        setSaveState('saved')
        live.touchList()
        return n.id
      } catch (e) {
        setSaveState('error')
        return idRef.current
      }
    }
    const p = chain.current.then(run, run)
    chain.current = p
    return p
  }, [])

  /** The note id, creating the note first when needed (sources need a note). */
  const ensureId = useCallback(async (): Promise<string> => {
    if (idRef.current) return idRef.current
    await chain.current.catch(() => undefined)
    if (idRef.current) return idRef.current
    const n = await call('notes.create', latest.current())
    idRef.current = n.id
    setNote(n)
    live.touchList()
    return n.id
  }, [])

  const debouncer = useMemo(() => createDebouncer(() => { void scanTypedUrls(false); void save() }, AUTOSAVE_MS), []) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = () => { setSaveState((s) => (s === 'saving' ? s : 'idle')); debouncer.trigger() }
  useEffect(() => () => debouncer.flush(), [debouncer])

  const close = async () => {
    debouncer.cancel()
    await scanTypedUrls(true)
    if (!isEmpty() || idRef.current) await save()
    onClose()
  }

  /* ---------- sources ---------- */
  const addUrl = async (raw: string, force = false): Promise<void> => {
    const c = classifyUrl(raw)
    if (!c) { notice({ kind: 'notUrl' }); return }
    if (!force && sources.some((s) => s.url === c.url)) return
    if (sources.length + uploads.length >= MAX_SOURCES_PER_NOTE) { notice({ kind: 'limit' }); return }
    seenUrls.current.add(raw); seenUrls.current.add(c.url)
    try {
      const id = await ensureId()
      const r = await call('sources.addUrl', { noteId: id, url: c.url, ...(force ? { force: true } : {}) })
      if ('duplicate' in r) { notice({ kind: 'duplicate', url: c.url, hit: r.duplicate }); return }
      setSources((ss) => [...ss.filter((s) => s.id !== r.source.id), r.source])
      setShowSummary(true)
      live.touchList()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'invalid_url') notice({ kind: 'notUrl' })
      else if (e instanceof ApiError && e.code === 'too_many_sources') notice({ kind: 'limit' })
      else notice({ kind: 'error', text: msg(e) })
    }
  }

  /** URLs typed in the body become sources once complete (followed by a space or a line break; all of them on close). REQ-03.1 */
  const scanTypedUrls = async (all: boolean) => {
    const text = checklist ? checklist.map((i) => i.text).join('\n') : body
    const re = /https?:\/\/[^\s<>"')\]]+(?=[\s]|$)/g
    for (const m of text.matchAll(re)) {
      const end = (m.index ?? 0) + m[0].length
      if (!all && end >= text.length) continue
      const u = m[0].replace(/[.,;:!?]+$/, '')
      if (seenUrls.current.has(u)) continue
      seenUrls.current.add(u)
      if (classifyUrl(u)) await addUrl(u)
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    const text = e.clipboardData.getData('text/plain')
    const files = [...e.clipboardData.files]
    if (files.length) { e.preventDefault(); void addFiles(files); return }
    const urls = findUrls(text)
    if (!urls.length) return
    const onlyUrls = text.trim().split(/\s+/).every((w) => urls.includes(w.replace(/[.,;:!?]+$/, '')))
    if (onlyUrls) e.preventDefault()   // NFR-03: a pasted link becomes the source, nothing else to do
    for (const u of urls) { seenUrls.current.add(u); void addUrl(u) }
  }

  const addFiles = async (files: File[]) => {
    for (const f of files) {
      const c = checkFile(f)
      if (!c.ok) { notice({ kind: 'refused', name: f.name, reason: c.reason }); continue }
      if (sources.length + uploads.length >= MAX_SOURCES_PER_NOTE) { notice({ kind: 'limit' }); break }
      const row: UploadRow = { id: Math.random(), name: f.name, pct: 0 }
      setUploads((u) => [...u, row])
      try {
        const id = await ensureId()
        const h = upload(id, f, (fr) => setUploads((u) => u.map((x) => (x.id === row.id ? { ...x, pct: Math.round(fr * 100) } : x))))
        const s = await h.promise
        setSources((ss) => [...ss, s])
        setShowSummary(true)
        live.touchList()
      } catch (e) {
        if (e instanceof ApiError && e.code === 'too_large') notice({ kind: 'refused', name: f.name, reason: 'size' })
        else if (e instanceof ApiError && (e.code === 'unsupported_type' || e.code === 'unsupported')) notice({ kind: 'refused', name: f.name, reason: 'type' })
        else if (e instanceof ApiError && e.code === 'too_many_sources') notice({ kind: 'limit' })
        else notice({ kind: 'error', text: t('editor.uploadFailed', { name: f.name, message: msg(e) }) })
      } finally {
        setUploads((u) => u.filter((x) => x.id !== row.id))
      }
    }
  }

  const sourceOp = async (op: () => Promise<Note>) => {
    try { const n = await op(); applyNote(n, false); live.touchList() } catch (e) { notice({ kind: 'error', text: msg(e) }) }
  }

  /* ---------- wikilink autocomplete (REQ-10.4, 10.11) ---------- */
  const [link, setLink] = useState<{ query: string; items: { id: string; title: string }[]; active: number } | null>(null)
  const linkSeq = useRef(0)
  const updateLinkQuery = (text: string, caret: number) => {
    const open = openLinkQuery(text, caret)
    if (!open) { if (link) setLink(null); return }
    const my = ++linkSeq.current
    setLink((l) => ({ query: open.query, items: l?.items ?? [], active: 0 }))
    setTimeout(() => {
      if (my !== linkSeq.current) return
      call('notes.titles', { q: open.query, ...(idRef.current ? { exclude: idRef.current } : {}) })
        .then((items) => { if (my === linkSeq.current) setLink({ query: open.query, items: items.slice(0, 8), active: 0 }) })
        .catch(() => undefined)
    }, 120)
  }
  const pickLink = (item: { id: string; title: string }) => {
    const ta = bodyRef.current
    if (!ta) return
    const r = insertLink(body, ta.selectionStart, item.title)
    linkMap.current = { ...linkMap.current, [item.title]: item.id }
    setBody(r.text); setLink(null); changed()
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(r.caret, r.caret) })
  }
  const onBodyKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!link || link.items.length === 0) { if (link && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLink(null) } return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setLink({ ...link, active: (link.active + 1) % link.items.length }) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setLink({ ...link, active: (link.active - 1 + link.items.length) % link.items.length }) }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickLink(link.items[link.active]) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLink(null) }
  }

  /* ---------- checklist (REQ-02.13) ---------- */
  const toggleChecklist = () => {
    if (checklist) { setBody(checklist.map((i) => i.text).join('\n')); setChecklist(null) }
    else setChecklist(body.split('\n').map((l) => l.trim()).filter(Boolean).map((text) => ({ id: newId(), text, done: false })))
    changed()
  }

  /* ---------- summary settings ---------- */
  const summary = note?.summary ?? null
  const needsRegenerate = !!summary && !!note && (note.length !== length || note.framework !== framework || note.objective !== objective || note.summaryLang !== summaryLang || modelKey(note.model) !== modelKey(model))
  const regenerate = async () => {
    const id = idRef.current
    if (!id) return
    debouncer.cancel()
    await save()
    try { const n = await call('notes.regenerate', { id, patch: { length, framework, objective, summaryLang, model } }); applyNote(n, false); sn.toast(t('toast.regenerating')); live.touchList() }
    catch (e) { notice({ kind: 'error', text: msg(e) }) }
  }
  const langs = useMemo(() => languageOptions(sn.intl, summaryLang), [sn.intl, summaryLang])

  const doDelete = async () => {
    setConfirmDelete(false)
    debouncer.cancel()
    const id = idRef.current
    if (id) {
      try { await chain.current.catch(() => undefined); await call('notes.trash', { id }); sn.toast(t('toast.trashed')); live.touchList() } catch (e) { notice({ kind: 'error', text: msg(e) }); return }
    }
    onClose()
  }
  const doArchive = async () => {
    debouncer.cancel()
    const id = (await save()) ?? idRef.current
    if (id) { try { await call('notes.archive', { id, archived: true }); sn.toast(t('toast.archived')); live.touchList() } catch (e) { notice({ kind: 'error', text: msg(e) }); return } }
    onClose()
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDragging(false); const files = [...e.dataTransfer.files]; if (files.length) void addFiles(files) }
  const failedCount = sources.filter((s) => s.status === 'failed').length
  const isNew = !note && !req.id

  return (
    <Modal open onClose={() => void close()} labelledBy={titleId} size="lg" className={cx('sn-editor', 'sn-note--' + color)} initialFocus={bodyRef}>
      <div className="sn-editor__scroll" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false) }} onDrop={onDrop}>
        <div className="sn-sr" id={titleId}>{isNew ? t('editor.new') : t('editor.edit')}</div>
        <div className="sn-editor__head">
          <input className="sn-editor__title" value={title} placeholder={t('editor.title')} aria-label={t('editor.title')} dir="auto" disabled={!loaded}
            onChange={(e) => { setTitle(e.target.value); changed() }} onPaste={onPaste} />
          <IconButton label={pinned ? t('editor.unpin') : t('editor.pin')} icon={pinned ? PinOff : Pin} pressed={pinned} onClick={() => { setPinned(!pinned); changed() }} />
        </div>

        {checklist ? (
          <ul className="sn-checkedit" aria-label={t('editor.body')}>
            {checklist.map((it, i) => (
              <li key={it.id} className={cx(it.done && 'is-done')}>
                <button type="button" role="checkbox" aria-checked={it.done} className="sn-checkbox" aria-label={t('editor.itemDone', { text: it.text })}
                  onClick={() => { setChecklist(checklist.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x))); changed() }}>
                  <Ico icon={it.done ? SquareCheck : Square} size={16} />
                </button>
                <input value={it.text} dir="auto" aria-label={t('editor.addItem')} onPaste={onPaste}
                  onChange={(e) => { setChecklist(checklist.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x))); changed() }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); const n = { id: newId(), text: '', done: false }; const next = [...checklist]; next.splice(i + 1, 0, n); setChecklist(next); requestAnimationFrame(() => (document.querySelector('[data-item="' + n.id + '"]') as HTMLInputElement | null)?.focus()) }
                    else if (e.key === 'Backspace' && !it.text && checklist.length > 1) { e.preventDefault(); setChecklist(checklist.filter((x) => x.id !== it.id)); changed() }
                  }} data-item={it.id} />
                <IconButton label={t('editor.removeItem')} icon={X} size="sm" small onClick={() => { setChecklist(checklist.filter((x) => x.id !== it.id)); changed() }} />
              </li>
            ))}
            <li className="sn-checkedit__add">
              <Ico icon={Plus} size={16} />
              <input placeholder={t('editor.addItem')} aria-label={t('editor.addItem')} dir="auto" data-autofocus
                onKeyDown={(e) => { const v = (e.target as HTMLInputElement).value; if (e.key === 'Enter' && v.trim()) { e.preventDefault(); setChecklist([...checklist, { id: newId(), text: v.trim(), done: false }]); (e.target as HTMLInputElement).value = ''; changed() } }}
                onPaste={onPaste} />
            </li>
          </ul>
        ) : (
          <div className="sn-editor__bodywrap">
            <textarea ref={bodyRef} className="sn-editor__body" value={body} placeholder={t('editor.bodyPlaceholder')} aria-label={t('editor.body')} dir="auto" disabled={!loaded}
              rows={5} onPaste={onPaste} onKeyDown={onBodyKey}
              aria-autocomplete="list" aria-expanded={!!link && link.items.length > 0} aria-controls={titleId + 'links'}
              aria-activedescendant={link && link.items.length ? titleId + 'l' + link.active : undefined}
              onChange={(e) => { setBody(e.target.value); changed(); updateLinkQuery(e.target.value, e.target.selectionStart) }}
              onSelect={(e) => { if (link) updateLinkQuery(body, (e.target as HTMLTextAreaElement).selectionStart) }}
              onBlur={() => setTimeout(() => setLink(null), 150)} />
            {link && (
              <div className="sn-linkpop" role="listbox" id={titleId + 'links'} aria-label={t('editor.links', { q: link.query })}>
                {link.items.length === 0 ? <div className="sn-linkpop__none">{t('editor.noLinks')}</div> : link.items.map((it, i) => (
                  <div key={it.id} id={titleId + 'l' + i} role="option" aria-selected={i === link.active} className={cx('sn-linkpop__item', i === link.active && 'is-active')}
                    onMouseDown={(e) => { e.preventDefault(); pickLink(it) }} dir="auto">{it.title || t('card.untitled')}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {notices.length > 0 && (
          <div className="sn-notices">
            {notices.map((n, i) => <NoticeView key={i} n={n} onClose={() => dropNotice(n)} onAddAnyway={(url) => { dropNotice(n); void addUrl(url, true) }} />)}
          </div>
        )}

        {(sources.length > 0 || uploads.length > 0) && (
          <section className="sn-sources" aria-label={t('editor.sources')}>
            <div className="sn-sources__head">
              <span className="sn-label-strong">{t('editor.sources')}</span>
              <span className="sn-caption">{t('editor.sourcesCount', { n: sources.length, max: MAX_SOURCES_PER_NOTE })}</span>
              {failedCount > 0 && idRef.current && <Button size="sm" icon={RefreshCw} onClick={() => sourceOp(() => call('sources.retry', { noteId: idRef.current as string }))}>{t('editor.retry')}</Button>}
            </div>
            <ul className="sn-sources__list">
              {sources.map((s) => (
                <li key={s.id} className="sn-source">
                  <span className="sn-source__icon" title={t(('kind.' + s.kind) as Key)}><Ico icon={KIND_ICON[s.kind]} size={16} /></span>
                  <div className="sn-source__text">
                    <div className="sn-source__title" dir="auto">{s.title || s.file?.name || s.url}</div>
                    <div className="sn-source__sub">{s.url ? hostOf(s.url) : t(('kind.' + s.kind) as Key)}{s.pasted ? ' · ' + t('source.pasted') : ''}</div>
                  </div>
                  <StatusChip t={t} status={s.status} reason={s.statusReason} source />
                  {s.status === 'failed' && <IconButton label={t('editor.pasteContent')} icon={ClipboardPaste} size="sm" onClick={() => setPasteFor(pasteFor === s.id ? null : s.id)} pressed={pasteFor === s.id} />}
                  <IconButton label={t('editor.removeSource')} icon={X} size="sm" onClick={() => sourceOp(() => call('sources.remove', { id: s.id }))} />
                  {pasteFor === s.id && <PasteBox onCancel={() => setPasteFor(null)} onSave={(text) => { setPasteFor(null); void sourceOp(() => call('sources.paste', { id: s.id, text })) }} />}
                </li>
              ))}
              {uploads.map((u) => (
                <li key={u.id} className="sn-source">
                  <span className="sn-source__icon"><Ico icon={Paperclip} size={16} /></span>
                  <div className="sn-source__text">
                    <div className="sn-source__title" dir="auto">{t('editor.uploading', { name: u.name })}</div>
                    <div className="sn-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.pct} aria-label={t('editor.uploading', { name: u.name })}><span style={{ width: u.pct + '%' }} /></div>
                  </div>
                  <span className="sn-caption">{t('upload.progress', { pct: u.pct })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <details className="sn-sumset" open={showSummary} onToggle={(e) => setShowSummary((e.target as HTMLDetailsElement).open)}>
          <summary><span className="sn-label-strong">{t('editor.summary')}</span><span className="sn-caption">{t('editor.summaryHint')}</span></summary>
          <div className="sn-sumset__grid">
            <Field label={t('editor.objective')} htmlFor={titleId + 'obj'}>
              <textarea id={titleId + 'obj'} className="sn-input" rows={2} value={objective} placeholder={t('editor.objectivePlaceholder')} dir="auto"
                onChange={(e) => { setObjective(e.target.value); changed() }} />
            </Field>
            <Field label={t('editor.length')}>
              <Segmented label={t('editor.length')} value={length} onChange={(v) => { setLength(v); changed() }}
                options={(['short', 'medium', 'detailed'] as Length[]).map((l) => ({ value: l, label: t(('length.' + l) as Key), title: t(('length.' + l + '.desc') as Key) }))} />
            </Field>
            <Field label={t('editor.framework')} htmlFor={titleId + 'fw'} hint={t(('fw.' + framework + '.desc') as Key)}>
              <Select id={titleId + 'fw'} value={framework} onChange={(v) => { setFramework(v as Framework); changed() }}>
                {FRAMEWORKS.map((f) => <option key={f} value={f}>{t(('fw.' + f) as Key)}</option>)}
              </Select>
            </Field>
            <Field label={t('editor.language')} htmlFor={titleId + 'lang'} hint={!langTouched.current && settings.languageRule === 'auto' ? t('editor.languageAuto') : undefined}>
              <Select id={titleId + 'lang'} value={summaryLang} onChange={(v) => { langTouched.current = true; setSummaryLang(v); changed() }}>
                {langs.map((l) => <option key={l.tag} value={l.tag}>{l.name}</option>)}
              </Select>
            </Field>
            <Field label={t('editor.model')} htmlFor={titleId + 'model'}>
              <ModelSelect id={titleId + 'model'} value={model} onChange={(m) => { setModel(m); changed() }} />
            </Field>
          </div>
          {needsRegenerate && (
            <div className="sn-regen">
              <span className="sn-caption">{t('editor.regenerateHint')}</span>
              <Button variant="primary" size="sm" icon={RefreshCw} onClick={() => void regenerate()}>{t('editor.regenerate')}</Button>
            </div>
          )}
        </details>

        {dragging && <div className="sn-dropzone" aria-hidden><Ico icon={Paperclip} size={16} /><span>{t('editor.dropHere')}</span></div>}
      </div>

      <div className="sn-editor__bar">
        <div className="sn-editor__tools">
          <IconButton label={checklist ? t('editor.plain') : t('editor.checklist')} icon={ListChecks} pressed={!!checklist} onClick={toggleChecklist} />
          <ColorButton value={color} size="md" onPick={(c) => { setColor(c); changed() }} />
          <LabelsButton value={labels} onChange={(l) => { setLabels(l); changed() }} />
          <IconButton label={t('editor.attach')} icon={Paperclip} onClick={() => fileRef.current?.click()} />
          <input ref={fileRef} type="file" hidden multiple accept={ACCEPT_ATTR} onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; void addFiles(fs) }} />
          <IconButton label={t('editor.archive')} icon={Archive} onClick={() => void doArchive()} />
          <IconButton label={t('editor.delete')} icon={Trash} onClick={() => setConfirmDelete(true)} />
        </div>
        <div className="sn-editor__state" aria-live="polite">
          {saveState === 'saving' ? t('common.saving') : saveState === 'saved' ? t('common.saved') : saveState === 'error' ? t('common.saveFailed') : note ? t('editor.edited', { when: formatRelative(note.updatedAt, sn.intl) }) : ''}
        </div>
        <Button variant="primary" onClick={() => void close()}>{t('common.close')}</Button>
      </div>
      {labels.length > 0 && (
        <div className="sn-editor__labels">
          {labels.map((l) => (
            <span key={l} className="sn-label sn-label--removable" dir="auto">{l}
              <button type="button" aria-label={t('editor.removeLabel', { name: l })} onClick={() => { setLabels(labels.filter((x) => x !== l)); changed() }}><Ico icon={X} size={14} /></button>
            </span>
          ))}
        </div>
      )}
      <ConfirmDialog open={confirmDelete} danger title={t('editor.confirmDelete.title')} text={t('editor.confirmDelete.text')} confirmLabel={t('editor.confirmDelete.action')}
        cancelLabel={t('common.cancel')} onConfirm={() => void doDelete()} onCancel={() => setConfirmDelete(false)} />
    </Modal>
  )
}

function safeDetect(text: string): string | null {
  try { return typeof detectLang === 'function' ? detectLang(text) : null } catch { return null }
}
function msg(e: unknown): string { return e instanceof Error ? e.message : String(e) }
export function hostOf(url: string): string { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

function NoticeView({ n, onClose, onAddAnyway }: { n: Notice; onClose: () => void; onAddAnyway: (url: string) => void }) {
  const sn = useSn()
  const { t } = sn
  let text: string
  let extra: React.ReactNode = null
  if (n.kind === 'refused') {
    text = t(('editor.refused.' + n.reason) as Key, { name: n.name, max: MAX_MB })
    extra = <div className="sn-notice__sub">{t('editor.refused.accepted', { types: ACCEPTED_LABEL, max: MAX_MB })}</div>
  } else if (n.kind === 'duplicate') {
    text = t('editor.duplicate', { title: n.hit.title || t('card.untitled') })
    extra = (
      <div className="sn-notice__actions">
        <Button size="sm" variant="ghost" onClick={() => sn.openNote(n.hit.noteId)}>{t('editor.duplicateOpen')}</Button>
        <Button size="sm" onClick={() => onAddAnyway(n.url)}>{t('editor.addAnyway')}</Button>
      </div>
    )
  } else if (n.kind === 'limit') text = t('editor.limit', { max: MAX_SOURCES_PER_NOTE })
  else if (n.kind === 'notUrl') text = t('editor.notUrl')
  else text = n.text
  return (
    <div className={cx('sn-notice', (n.kind === 'refused' || n.kind === 'error' || n.kind === 'limit') && 'sn-notice--warn')} role="alert">
      <div className="sn-notice__main"><div dir="auto">{text}</div>{extra}</div>
      <IconButton label={t('common.close')} icon={X} size="sm" small onClick={onClose} />
    </div>
  )
}

function PasteBox({ onSave, onCancel }: { onSave: (text: string) => void; onCancel: () => void }) {
  const { t } = useSn()
  const [text, setText] = useState('')
  return (
    <div className="sn-pastebox">
      <label className="sn-caption">{t('editor.pasteHint')}<textarea className="sn-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} dir="auto" autoFocus /></label>
      <div className="sn-pastebox__actions">
        <Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button size="sm" variant="primary" disabled={!text.trim()} onClick={() => onSave(text)}>{t('editor.pasteSave')}</Button>
      </div>
    </div>
  )
}

/** Model picker from models.list, preset to the settings default (REQ-03.15). */
export function ModelSelect({ id, value, onChange, settingsMode }: { id?: string; value: ModelRef | null; onChange: (m: ModelRef | null) => void; settingsMode?: boolean }) {
  const sn = useSn()
  const { t } = sn
  const cat = sn.models
  const name = (m: ModelRef | null) => {
    if (!m) return ''
    for (const g of cat?.groups ?? []) for (const x of g.models) if (x.provider === m.provider && x.model === m.model) return x.name
    return m.model
  }
  const dsh = cat?.dshDefault ?? null
  const defaultLabel = settingsMode ? t('settings.modelDsh', { name: name(dsh) || '…' })
    : sn.settings.defaultModel ? t('editor.modelDefault', { name: name(sn.settings.defaultModel) }) : t('editor.modelDefault', { name: name(dsh) || t('editor.modelDsh') })
  const known = !value || (cat?.groups ?? []).some((g) => g.models.some((m) => m.provider === value.provider && m.model === value.model))
  return (
    <Select id={id} value={modelKey(value)} onChange={(k) => onChange(parseModelKey(k))}>
      <option value="">{defaultLabel}</option>
      {!known && value && <option value={modelKey(value)}>{value.model}</option>}
      {(cat?.groups ?? []).map((g) => (
        <optgroup key={g.id} label={g.name}>
          {g.models.map((m) => <option key={m.provider + m.model} value={modelKey(m)}>{m.name}</option>)}
        </optgroup>
      ))}
    </Select>
  )
}

function LabelsButton({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const sn = useSn()
  const { t } = sn
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const ref = useRef<HTMLButtonElement>(null)
  const all = [...new Set([...sn.labels, ...value])].sort((a, b) => a.localeCompare(b))
  const shown = all.filter((l) => !draft.trim() || l.toLowerCase().includes(draft.trim().toLowerCase()))
  const exact = all.some((l) => l.toLowerCase() === draft.trim().toLowerCase())
  const add = () => { const v = draft.trim().slice(0, 50); if (!v) return; if (!value.includes(v)) onChange([...value, v]); setDraft('') }
  return (
    <>
      <IconButton label={t('editor.labels')} icon={Tag} buttonRef={ref} expanded={open} haspopup="dialog" onClick={() => setOpen((o) => !o)} />
      <Popover anchor={ref} open={open} onClose={() => setOpen(false)} label={t('editor.labels')} className="sn-menu sn-menu--labels">
        <input className="sn-input sn-input--sm" value={draft} placeholder={t('editor.newLabel')} aria-label={t('editor.newLabel')} dir="auto" data-autofocus
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <div className="sn-menu__list">
          {shown.map((l) => (
            <label key={l} className="sn-menu__check">
              <input type="checkbox" checked={value.includes(l)} onChange={() => onChange(value.includes(l) ? value.filter((x) => x !== l) : [...value, l])} />
              <span dir="auto">{l}</span>
            </label>
          ))}
        </div>
        {draft.trim() && !exact && <Button size="sm" icon={Plus} variant="ghost" onClick={add}>{t('editor.createLabel', { name: draft.trim() })}</Button>}
      </Popover>
    </>
  )
}
