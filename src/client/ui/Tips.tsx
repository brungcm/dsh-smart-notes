/** Tips tab and tip cards (REQ-11.7, 11.9, 11.10, 11.14, 11.15). */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { Tip } from '../../shared/types.ts'
import { call } from '../api.ts'
import { translationText } from '../translation-catalog.ts'
import { live } from '../live.ts'
import { formatRelative } from '../logic/time.ts'
import { useSn } from './context.tsx'
import { Check, ExternalLink, FolderGit2, Ico, Lightbulb, ThumbsUp, X } from './icons.tsx'
import { Button, Empty, Spinner, cx } from './kit.tsx'

export function TipCard({ tip, onChange, compact }: { tip: Tip; onChange: (t: Tip) => void; compact?: boolean }) {
  const sn = useSn()
  const { t } = sn
  const [translated, setTranslated] = useState<Tip | null>(null)
  const [translating, setTranslating] = useState(false)
  const tr = translationText(sn.intl)
  const show = translated ?? tip
  const translate = async () => { setTranslating(true); try { const r = await call('tips.translate', { ids: [tip.id], lang: sn.settings.languageRule === 'auto' ? sn.intl : sn.settings.languageRule }); setTranslated(r[0] ?? null) } catch { sn.toast(tr.error) } finally { setTranslating(false) } }
  const mark = (action: 'read' | 'useful' | 'dismissed') => {
    const optimistic: Tip = { ...tip, readAt: tip.readAt ?? new Date().toISOString(), verdict: action === 'read' ? tip.verdict : action }
    onChange(optimistic)
    call('tips.mark', { id: tip.id, action }).then(onChange).catch((e) => { onChange(tip); sn.toast(t('common.error', { message: e instanceof Error ? e.message : String(e) })) })
  }
  const unread = !tip.readAt
  return (
    <article className={cx('sn-tip', unread && 'is-unread', tip.verdict === 'dismissed' && 'is-dismissed')} aria-label={show.projectName + ' · ' + show.noteTitle}>
      <div className="sn-tip__head">
        <span className="sn-tip__icon"><Ico icon={FolderGit2} size={16} /></span>
        <div className="sn-tip__project">
          <div className="sn-tip__name" dir="auto">{tip.projectName}</div>
          <div className="sn-caption sn-ellipsis" title={tip.projectPath}>{tip.projectPath}</div>
        </div>
        {unread && <span className="sn-pill sn-pill--accent">{t('tips.unread')}</span>}
      </div>
      {!compact && (
        <button type="button" className="sn-tip__note" onClick={() => { if (unread) mark('read'); sn.openNote(tip.noteId) }}>
          <Ico icon={ExternalLink} size={14} /><span dir="auto">{tip.noteTitle || t('card.untitled')}</span>
        </button>
      )}
      <div className="sn-tip__block"><div className="sn-label-strong">{t('tips.why')}</div><p dir="auto">{show.why}</p></div>
      <div className="sn-tip__block"><div className="sn-label-strong">{t('tips.how')}</div><p dir="auto">{show.how}</p></div>
      <div className="sn-tip__foot">
        <span className="sn-caption">{formatRelative(tip.createdAt, sn.intl)}</span>
        <div className="sn-tip__actions"><Button size="sm" variant="ghost" onClick={translate} disabled={translating}>{translating ? tr.translating : tr.translate}</Button>{translated && <Button size="sm" variant="ghost" onClick={() => setTranslated(null)}>{tr.original}</Button>}
          {tip.verdict === 'useful' ? <span className="sn-pill sn-pill--accent"><Ico icon={Check} size={14} />{t('tips.markedUseful')}</span>
            : tip.verdict === 'dismissed' ? <span className="sn-pill">{t('tips.dismissed')}</span> : (
              <>
                <Button size="sm" variant="ghost" icon={X} onClick={() => mark('dismissed')}>{t('tips.dismiss')}</Button>
                <Button size="sm" icon={ThumbsUp} onClick={() => mark('useful')}>{t('tips.useful')}</Button>
              </>
            )}
        </div>
      </div>
    </article>
  )
}

export function TipsView() {
  const sn = useSn()
  const { t } = sn
  const [tips, setTips] = useState<Tip[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const snap = useSyncExternalStore(live.subscribe, live.getSnapshot)
  const load = useCallback(() => {
    call('tips.list', {}).then((l) => { setTips(l); setError(null) }).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [])
  useEffect(() => { load() }, [load, snap.unreadTips])
  useEffect(() => { if (tips) live.setUnread(tips.filter((x) => !x.readAt).length) }, [tips])
  const update = (n: Tip) => setTips((ts) => ts && ts.map((x) => (x.id === n.id ? n : x)))
  if (error && !tips) return <Empty icon={Lightbulb} title={t('common.error', { message: error })} action={<Button onClick={load}>{t('common.retry')}</Button>} />
  if (!tips) return <div className="sn-center"><Spinner label={t('common.loading')} /></div>
  const sorted = [...tips].sort((a, b) => (a.readAt ? 1 : 0) - (b.readAt ? 1 : 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const unread = tips.filter((x) => !x.readAt)
  return (
    <div className="sn-tips">
      <div className="sn-pagehead">
        <div>
          <div className="sn-h1">{t('tips.title')}</div>
          <p className="sn-muted">{t('tips.intro')}</p>
        </div>
        {unread.length > 0 && <Button variant="ghost" icon={Check} onClick={() => { for (const x of unread) { update({ ...x, readAt: new Date().toISOString() }); call('tips.mark', { id: x.id, action: 'read' }).catch(() => undefined) } }}>{t('tips.markAllRead')}</Button>}
      </div>
      {sorted.length === 0 ? <Empty icon={Lightbulb} title={t('tips.empty')} text={t('tips.emptyText')} /> : (
        <div className="sn-tipgrid">{sorted.map((tp) => <TipCard key={tp.id} tip={tp} onChange={update} />)}</div>
      )}
    </div>
  )
}
