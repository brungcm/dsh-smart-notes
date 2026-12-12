/** Settings (REQ-12.1–12.4, REQ-09.1, 09.2, REQ-11.2, 11.4, NFR-24): defaults, projects, tools and usage. */
import { useEffect, useMemo, useState } from 'react'
import { FRAMEWORKS, type Framework, type Length, type Project, type Settings as S } from '../../shared/types.ts'
import type { Key } from '../i18n/index.ts'
import { call } from '../api.ts'
import { languageOptions } from '../logic/langs.ts'
import { formatRelative } from '../logic/time.ts'
import { useSn } from './context.tsx'
import { ModelSelect } from './Editor.tsx'
import { ChevronDown, FolderGit2, Gauge, Ico, RefreshCw, Wrench } from './icons.tsx'
import { Button, Field, Segmented, Select, Spinner, Switch, cx } from './kit.tsx'

type ToolsStatus = { ytDlp: string | null; ffmpeg: string | null; stt: boolean; sttLanguages: string[]; llm: boolean }
type Ws = { id: string; title: string; path: string; excluded: boolean }

export function SettingsView() {
  const sn = useSn()
  const { t, settings } = sn
  const [proj, setProj] = useState<{ workspaces: Ws[]; projects: Project[] } | null>(null)
  const [tools, setTools] = useState<ToolsStatus | null>(null)
  const [usage, setUsage] = useState<{ tokens: number; cap: number | null } | null>(null)
  const [capDraft, setCapDraft] = useState(settings.dailyTokenCap ? String(settings.dailyTokenCap) : '')
  const langs = useMemo(() => languageOptions(sn.intl, settings.languageRule === 'auto' ? null : settings.languageRule), [sn.intl, settings.languageRule])

  useEffect(() => {
    call('projects.list', {}).then(setProj).catch(() => setProj({ workspaces: [], projects: [] }))
    call('tools.status', {}).then(setTools).catch(() => undefined)
    call('usage.today', {}).then(setUsage).catch(() => undefined)
  }, [])

  const save = (patch: Partial<S>) => {
    const prev = settings
    sn.setSettings({ ...settings, ...patch })
    call('settings.update', patch).then((s) => { sn.setSettings(s); sn.toast(t('settings.saved')) })
      .catch((e) => { sn.setSettings(prev); sn.toast(t('common.error', { message: e instanceof Error ? e.message : String(e) })) })
  }
  const toggleWs = (ws: Ws) => {
    const excluded = ws.excluded ? settings.excludedWorkspaces.filter((x) => x !== ws.id) : [...settings.excludedWorkspaces, ws.id]
    setProj((p) => p && { ...p, workspaces: p.workspaces.map((w) => (w.id === ws.id ? { ...w, excluded: !ws.excluded } : w)) })
    save({ excludedWorkspaces: excluded })
  }
  const capOn = settings.dailyTokenCap !== null

  return (
    <div className="sn-settings">
      <div className="sn-pagehead"><div className="sn-h1">{t('settings.title')}</div></div>

      <section className="sn-sec" aria-labelledby="sn-set-def">
        <h2 className="sn-h2" id="sn-set-def">{t('settings.defaults')}</h2>
        <p className="sn-muted">{t('settings.defaultsHint')}</p>
        <div className="sn-setgrid">
          <Field label={t('settings.length')}>
            <Segmented label={t('settings.length')} value={settings.defaultLength} onChange={(v: Length) => save({ defaultLength: v })}
              options={(['short', 'medium', 'detailed'] as Length[]).map((l) => ({ value: l, label: t(('length.' + l) as Key), title: t(('length.' + l + '.desc') as Key) }))} />
            <div className="sn-field__hint">{t(('length.' + settings.defaultLength + '.desc') as Key)}</div>
          </Field>
          <Field label={t('settings.language')} htmlFor="sn-set-lang">
            <Select id="sn-set-lang" value={settings.languageRule} onChange={(v) => save({ languageRule: v })}>
              <option value="auto">{t('settings.languageAuto')}</option>
              {langs.map((l) => <option key={l.tag} value={l.tag}>{l.name}</option>)}
            </Select>
          </Field>
          <Field label={t('settings.model')} htmlFor="sn-set-model">
            <ModelSelect id="sn-set-model" value={settings.defaultModel} settingsMode onChange={(m) => save({ defaultModel: m })} />
          </Field>
          <Field label={t('settings.cap')} htmlFor="sn-set-cap" hint={t('settings.capHint')}>
            <div className="sn-inline-row">
              <Switch checked={capOn} label={t('settings.cap')} onChange={(on) => save({ dailyTokenCap: on ? Math.max(1000, Number(capDraft) || 200000) : null })} />
              {capOn ? (
                <>
                  <input id="sn-set-cap" className="sn-input sn-input--num" type="number" min={1000} step={1000} value={capDraft || String(settings.dailyTokenCap ?? '')}
                    onChange={(e) => setCapDraft(e.target.value)} onBlur={() => { const n = Math.round(Number(capDraft)); if (Number.isFinite(n) && n >= 1000 && n !== settings.dailyTokenCap) save({ dailyTokenCap: n }) }} />
                  <span className="sn-caption">{t('settings.capUnit')}</span>
                </>
              ) : <span className="sn-caption">{t('settings.capOff')}</span>}
            </div>
          </Field>
        </div>
        <div className="sn-field">
          <div className="sn-field__label" id="sn-set-fw">{t('settings.framework')}</div>
          <div className="sn-fwlist" role="radiogroup" aria-labelledby="sn-set-fw">
            {FRAMEWORKS.map((f: Framework) => (
              <label key={f} className={cx('sn-fwopt', settings.defaultFramework === f && 'is-on')}>
                <input type="radio" name="sn-fw" value={f} checked={settings.defaultFramework === f} onChange={() => save({ defaultFramework: f })} />
                <span className="sn-fwopt__text"><span className="sn-fwopt__name">{t(('fw.' + f) as Key)}</span><span className="sn-caption">{t(('fw.' + f + '.desc') as Key)}</span></span>
              </label>
            ))}
          </div>
        </div>
      </section>

      <section className="sn-sec" aria-labelledby="sn-set-proj">
        <div className="sn-sec__head">
          <h2 className="sn-h2" id="sn-set-proj">{t('settings.projects')}</h2>
          <Button size="sm" icon={RefreshCw} onClick={() => call('projects.rescan', {}).then(() => sn.toast(t('settings.rescanStarted'))).catch(() => undefined)}>{t('settings.rescan')}</Button>
        </div>
        <p className="sn-muted">{t('settings.projectsHint')}</p>
        {!proj ? <Spinner label={t('common.loading')} /> : (
          <ul className="sn-wslist">
            {proj.workspaces.map((ws) => <WorkspaceRow key={ws.id} ws={ws} projects={proj.projects.filter((p) => p.workspaceId === ws.id)} onToggle={() => toggleWs(ws)} />)}
          </ul>
        )}
      </section>

      <div className="sn-setcols">
        <section className="sn-sec" aria-labelledby="sn-set-tools">
          <h2 className="sn-h2" id="sn-set-tools"><Ico icon={Wrench} size={16} />{t('settings.tools')}</h2>
          <p className="sn-muted">{t('settings.toolsHint')}</p>
          {!tools ? <Spinner label={t('common.loading')} /> : (
            <dl className="sn-kv">
              <ToolRow name={t('settings.ytDlp')} ok={!!tools.ytDlp} detail={tools.ytDlp ?? t('settings.install', { cmd: 'brew install yt-dlp' })} />
              <ToolRow name={t('settings.ffmpeg')} ok={!!tools.ffmpeg} detail={tools.ffmpeg ?? t('settings.install', { cmd: 'brew install ffmpeg' })} />
              <ToolRow name={t('settings.stt')} ok={tools.stt} detail={tools.stt ? t('settings.sttLangs', { list: tools.sttLanguages.filter((l) => l !== 'auto').join(', ') }) : t('settings.unavailable')} />
              <ToolRow name={t('settings.llm')} ok={tools.llm} detail={tools.llm ? t('settings.available') : t('settings.unavailable')} />
            </dl>
          )}
        </section>
        <section className="sn-sec" aria-labelledby="sn-set-usage">
          <h2 className="sn-h2" id="sn-set-usage"><Ico icon={Gauge} size={16} />{t('settings.usage')}</h2>
          {!usage ? <Spinner label={t('common.loading')} /> : (
            <>
              <div className="sn-big">{usage.cap ? t('settings.usageOf', { n: usage.tokens.toLocaleString(sn.intl), cap: usage.cap.toLocaleString(sn.intl) }) : t('settings.usageTokens', { n: usage.tokens.toLocaleString(sn.intl) })}</div>
              {usage.cap ? <div className="sn-progress sn-progress--lg" role="progressbar" aria-valuemin={0} aria-valuemax={usage.cap} aria-valuenow={usage.tokens} aria-label={t('settings.usage')}>
                <span style={{ width: Math.min(100, (usage.tokens / usage.cap) * 100) + '%' }} /></div> : <p className="sn-caption">{t('settings.capOff')}</p>}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function ToolRow({ name, ok, detail }: { name: string; ok: boolean; detail: string }) {
  const { t } = useSn()
  return (
    <div className="sn-kv__row">
      <dt>{name}</dt>
      <dd><span className={cx('sn-status', ok ? 'sn-status--ready' : 'sn-status--failed')}><span className="sn-status__text">{ok ? t('settings.found') : t('settings.missing')}</span></span><span className="sn-caption sn-ellipsis" title={detail}>{detail}</span></dd>
    </div>
  )
}

function WorkspaceRow({ ws, projects, onToggle }: { ws: Ws; projects: Project[]; onToggle: () => void }) {
  const sn = useSn()
  const { t } = sn
  const [open, setOpen] = useState(false)
  const files = projects.reduce((n, p) => n + p.filesRead.length, 0)
  return (
    <li className={cx('sn-ws', ws.excluded && 'is-excluded')}>
      <div className="sn-ws__row">
        <span className="sn-ws__icon"><Ico icon={FolderGit2} size={16} /></span>
        <div className="sn-ws__text">
          <div className="sn-ws__title" dir="auto">{ws.title}</div>
          <div className="sn-caption sn-ellipsis" title={ws.path}>{ws.path}</div>
        </div>
        {!ws.excluded && projects.length > 0 && (
          <button type="button" className="sn-disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span>{t('settings.filesRead')} · {files}</span><Ico icon={ChevronDown} size={14} className={open ? 'sn-rot' : undefined} />
          </button>
        )}
        <Switch checked={!ws.excluded} label={t('settings.exclude') + ': ' + ws.title} onChange={onToggle} />
      </div>
      {open && !ws.excluded && (
        <ul className="sn-projlist">
          {projects.length === 0 && <li className="sn-caption">{t('settings.noProjects')}</li>}
          {projects.map((p) => (
            <li key={p.id} className="sn-proj">
              <div className="sn-proj__head"><span className="sn-label-strong" dir="auto">{p.name}</span><span className="sn-pill">{t(('settings.kind.' + p.kind) as Key)}</span>
                {p.scannedAt && <span className="sn-caption">{t('settings.scanned', { date: formatRelative(p.scannedAt, sn.intl) })}</span>}</div>
              {p.card?.purpose && <p className="sn-caption" dir="auto">{p.card.purpose}</p>}
              {p.filesRead.length ? <ul className="sn-files">{p.filesRead.map((f) => <li key={f}><code>{f}</code></li>)}</ul> : <p className="sn-caption">{t('settings.noFiles')}</p>}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
