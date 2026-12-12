/** Players and source previews (REQ-05.1–05.6, REQ-04.22, REQ-08.6), media carousel and transcript. */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { MediaItem, Segment, Source, TranscriptOrigin } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { fileUrl, mediaUrl } from '../api.ts'
import { formatBytes } from '../logic/files.ts'
import { formatDate, formatDuration, formatTimestamp } from '../logic/time.ts'
import { useSn } from './context.tsx'
import { hostOf } from './Editor.tsx'
import { ChevronLeft, ChevronRight, ExternalLink, Ico, KIND_ICON } from './icons.tsx'
import { Button, IconButton, cx, reasonText } from './kit.tsx'
import { reduceMotion } from './SummaryView.tsx'

export interface PlayerHandle { seek(ms: number): void; el(): HTMLElement | null }

const YT_ORIGIN = 'https://www.youtube-nocookie.com'
const PLATFORM: Record<string, Key> = { youtube: 'platform.youtube', x: 'platform.x', instagram: 'platform.instagram' }

/** Embedded player or post; on refusal or timeout shows the thumbnail with "Open on <platform>" (REQ-05.3). */
export const SourcePreview = forwardRef<PlayerHandle, { source: Source; index: number; total: number }>(function SourcePreview({ source, index, total }, ref) {
  const sn = useSn()
  const { t } = sn
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'refused'>('loading')
  const [height, setHeight] = useState<number | null>(null)
  const embed = source.embed
  const dark = typeof document !== 'undefined' && document.body.hasAttribute('data-ds-dark-theme')

  useImperativeHandle(ref, () => ({
    seek(ms: number) {
      const w = frame.current?.contentWindow
      if (!w || embed?.provider !== 'youtube') return
      const post = (func: string, args: unknown[]) => w.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), YT_ORIGIN)
      post('seekTo', [Math.max(0, ms / 1000), true]); post('playVideo', [])
      const r = box.current?.getBoundingClientRect()
      if (r && (r.top < 0 || r.bottom > window.innerHeight)) box.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' })
    },
    el: () => box.current,
  }), [embed])

  useEffect(() => {
    if (!embed) return
    setState('loading')
    const timer = setTimeout(() => setState((s) => (s === 'loading' ? 'refused' : s)), 15000)
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return
      let d: any = e.data
      if (typeof d === 'string') { try { d = JSON.parse(d) } catch { return } }
      if (!d || typeof d !== 'object') return
      if (embed.provider === 'youtube' && d.event === 'onError' && [2, 5, 100, 101, 150, 152, 153].includes(Number(d.info))) setState('refused')
      // X and Instagram prove the post rendered by messaging their size; a frame refused by X-Frame-Options/CSP still fires load but never messages (REQ-05.3).
      if (embed.provider === 'x') { const p = d['twttr.embed']; if (p?.method === 'twttr.private.resize' && p.params?.[0]?.height) { setHeight(Math.min(1400, Math.ceil(p.params[0].height))); setState('ok') } }
      if (embed.provider === 'instagram' && d.type === 'MEASURE' && d.details?.height) { setHeight(Math.min(1400, Math.ceil(d.details.height))); setState('ok') }
    }
    window.addEventListener('message', onMsg)
    return () => { clearTimeout(timer); window.removeEventListener('message', onMsg) }
  }, [embed])

  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (loadTimer.current) clearTimeout(loadTimer.current) }, [])
  const onLoad = () => {
    if (embed?.provider !== 'youtube') {
      if (loadTimer.current) clearTimeout(loadTimer.current)
      loadTimer.current = setTimeout(() => setState((s) => (s === 'loading' ? 'refused' : s)), 8000)
      return
    }
    setState('ok')
    if (embed?.provider === 'youtube') {
      const w = frame.current?.contentWindow
      w?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN)
      w?.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'], id: 1, channel: 'widget' }), YT_ORIGIN)
    }
  }

  const thumb = mediaUrl(source.thumbnail) ?? mediaUrl(source.media[0]?.posterSha ? 'file?sha=' + source.media[0].posterSha : source.media[0]?.sha ? 'file?sha=' + source.media[0].sha : null)
  const openHref = embed?.url ?? source.url
  const label = total > 1 ? t('detail.sourceN', { n: index + 1 }) + ' · ' : ''

  if (embed) {
    const platform = t(PLATFORM[embed.provider])
    const src = embed.provider === 'youtube'
      ? YT_ORIGIN + '/embed/' + encodeURIComponent(embed.id) + '?enablejsapi=1&rel=0&playsinline=1&origin=' + encodeURIComponent(location.origin)
      : embed.provider === 'x'
        ? 'https://platform.twitter.com/embed/Tweet.html?id=' + encodeURIComponent(embed.id) + '&dnt=true&hideThread=true&theme=' + (dark ? 'dark' : 'light')
        : embed.url.replace(/\/?$/, '/') + 'embed/captioned/'
    return (
      <div ref={box} className={cx('sn-player', 'sn-player--' + embed.provider)}>
        {state === 'refused' ? (
          <div className="sn-player__fallback">
            {thumb ? <img src={thumb} alt="" referrerPolicy="no-referrer" /> : <div className="sn-player__blank"><Ico icon={KIND_ICON[source.kind]} size={16} /></div>}
            <div className="sn-player__fallbackbar">
              <span className="sn-caption">{t('detail.embedFallback')}</span>
              {openHref && <a className="sn-btn sn-btn--primary sn-btn--sm" href={openHref} target="_blank" rel="noopener noreferrer"><Ico icon={ExternalLink} size={14} /><span className="sn-btn__label">{t('detail.openOn', { platform })}</span></a>}
            </div>
          </div>
        ) : (
          <div className="sn-player__frame" style={embed.provider === 'youtube' ? undefined : { height: height ?? (embed.provider === 'x' ? 560 : 680) }}>
            <iframe ref={frame} src={src} title={label + (source.title || platform)} onLoad={onLoad} loading="lazy"
              sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
          </div>
        )}
        <SourceMeta source={source} openLabel={t('detail.openOn', { platform })} />
      </div>
    )
  }
  // Articles, web pages and files: a preview card.
  const href = source.file ? fileUrl(source.file.sha) : source.url
  return (
    <div ref={box} className="sn-preview">
      {thumb && <img className="sn-preview__img" src={thumb} alt="" referrerPolicy="no-referrer" loading="lazy" />}
      <SourceMeta source={source} openLabel={t('detail.openSource')} href={href} />
    </div>
  )
})

function SourceMeta({ source, openLabel, href }: { source: Source; openLabel: string; href?: string | null }) {
  const sn = useSn()
  const { t } = sn
  const link = href ?? source.embed?.url ?? source.url
  const bits: string[] = []
  bits.push(source.siteName || (source.url ? hostOf(source.url) : t(('kind.' + source.kind) as Key)))
  if (source.author) bits.push(t('detail.by', { author: source.author }))
  if (source.publishedAt) bits.push(t('detail.published', { date: formatDate(source.publishedAt, sn.intl) }))
  if (source.durationS) bits.push(t('detail.duration', { duration: formatDuration(source.durationS) }))
  if (source.file) bits.push(formatBytes(source.file.size))
  if (source.lang) bits.push(t('detail.sourceLang', { lang: langName(source.lang, sn.intl) }))
  return (
    <div className="sn-srcmeta">
      <div className="sn-srcmeta__text">
        <div className="sn-srcmeta__title" dir="auto">{source.title || source.file?.name || source.url}</div>
        <div className="sn-caption">{bits.join(' · ')}</div>
        {source.status === 'failed' && <div className="sn-caption sn-text-err">{t('status.withReason', { status: t('source.failed'), reason: reasonText(t, source.statusReason) })}</div>}
      </div>
      {link && <a className="sn-btn sn-btn--ghost sn-btn--sm" href={link} target="_blank" rel="noopener noreferrer"><Ico icon={ExternalLink} size={14} /><span className="sn-btn__label">{openLabel}</span></a>}
    </div>
  )
}

export function langName(tag: string, intl: string): string {
  try { const n = new Intl.DisplayNames([intl], { type: 'language' }).of(tag); return n ? n.charAt(0).toLocaleUpperCase(intl) + n.slice(1) : tag } catch { return tag }
}

/** Post media in original order (REQ-05.6). */
export const Carousel = forwardRef<{ show(i: number): void }, { media: MediaItem[]; label: string }>(function Carousel({ media, label }, ref) {
  const sn = useSn()
  const { t } = sn
  const track = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(0)
  const go = (n: number) => {
    const k = Math.max(0, Math.min(media.length - 1, n))
    const el = track.current?.children[k] as HTMLElement | undefined
    if (el && track.current) track.current.scrollTo({ left: el.offsetLeft - track.current.offsetLeft, behavior: reduceMotion() ? 'auto' : 'smooth' })
    setI(k)
  }
  useImperativeHandle(ref, () => ({ show: (n: number) => { go(n); track.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }) } }))
  const onScroll = () => {
    const el = track.current
    if (!el) return
    const k = Math.round(el.scrollLeft / Math.max(1, el.clientWidth))
    if (k !== i) setI(Math.max(0, Math.min(media.length - 1, k)))
  }
  return (
    <div className="sn-carousel" role="region" aria-roledescription="carousel" aria-label={label}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1) } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1) } }}>
      <div className="sn-carousel__track" ref={track} onScroll={onScroll} tabIndex={0}>
        {media.map((m, k) => {
          const src = m.sha ? fileUrl(m.sha) : mediaUrl(m.url)
          const poster = m.posterSha ? fileUrl(m.posterSha) : undefined
          return (
            <figure key={k} className="sn-carousel__item" role="group" aria-roledescription="slide" aria-label={t('detail.media', { i: k + 1, n: media.length })}>
              <div className="sn-carousel__media">
                {m.kind === 'video'
                  ? <video src={src ?? undefined} poster={poster} controls preload="metadata" playsInline />
                  : src ? <img src={src} alt={m.description ?? ''} loading="lazy" referrerPolicy="no-referrer" /> : null}
              </div>
              <figcaption className="sn-caption" dir="auto">
                {m.described === 'yes' && m.description ? m.description
                  : m.described === 'no_vision' ? t('detail.notDescribed', { reason: reasonText(t, 'no_vision') })
                    : m.described === 'failed' ? t('detail.notDescribed', { reason: reasonText(t, 'llm_failed') }) : ''}
                {m.visibleText ? <span className="sn-carousel__ocr"> {t('detail.imageText', { text: m.visibleText })}</span> : null}
              </figcaption>
            </figure>
          )
        })}
      </div>
      {media.length > 1 && (
        <div className="sn-carousel__bar">
          <IconButton label={t('common.previous')} icon={ChevronLeft} size="sm" disabled={i === 0} onClick={() => go(i - 1)} />
          <span className="sn-caption" aria-live="polite">{t('common.of', { i: i + 1, n: media.length })}</span>
          <IconButton label={t('common.next')} icon={ChevronRight} size="sm" disabled={i >= media.length - 1} onClick={() => go(i + 1)} />
        </div>
      )}
    </div>
  )
})

/** Transcript with timestamps (REQ-05.4) that seek the player (REQ-05.5) and its origin (REQ-04.22). */
export function Transcript({ segments, origin, onSeek, title }: { segments: Segment[]; origin: TranscriptOrigin | null; onSeek: ((ms: number) => void) | null; title?: string }) {
  const { t } = useSn()
  const [all, setAll] = useState(false)
  const shown = all ? segments : segments.slice(0, 120)
  return (
    <div className="sn-transcript">
      <div className="sn-transcript__head">
        {title && <span className="sn-label-strong" dir="auto">{title}</span>}
        <span className="sn-pill">{t(('origin.' + (origin ?? 'missing')) as Key)}</span>
      </div>
      <ol className="sn-transcript__list">
        {shown.map((s, i) => (
          <li key={i}>
            {onSeek ? <button type="button" className="sn-ts" onClick={() => onSeek(s.startMs)} aria-label={t('detail.seek', { time: formatTimestamp(s.startMs) })}>{formatTimestamp(s.startMs)}</button>
              : <span className="sn-ts sn-ts--static">{formatTimestamp(s.startMs)}</span>}
            <span dir="auto">{s.text}</span>
          </li>
        ))}
      </ol>
      {segments.length > 120 && <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>{all ? t('common.showLess') : t('common.showAll')}</Button>}
    </div>
  )
}
