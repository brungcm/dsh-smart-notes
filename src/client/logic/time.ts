/** Time formatting. Pure. */

/** Transcript timestamp: m:ss below an hour, h:mm:ss above (REQ-05.4). */
export function formatTimestamp(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' + ss : m + ':' + ss
}

export function formatDuration(seconds: number | null): string {
  return seconds === null ? '' : formatTimestamp(seconds * 1000)
}

/** Relative time ("3 min ago") in the UI locale, absolute date after a week. */
export function formatRelative(iso: string, locale: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const diff = Math.round((t - now) / 1000)
  const abs = Math.abs(diff)
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    if (abs < 45) return rtf.format(0, 'second')
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute')
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
    if (abs < 7 * 86400) return rtf.format(Math.round(diff / 86400), 'day')
  } catch { /* fall through */ }
  return formatDate(iso, locale)
}

export function formatDate(iso: string, locale: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  try { return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(t) } catch { return iso.slice(0, 10) }
}
