import { SnError } from '../contracts.ts'
import type { ReasonCode } from '../../shared/types.ts'

/** HTTP status -> reason shown to the user (REQ-04.11). */
export function statusReason(status: number): ReasonCode {
  if (status === 401) return 'login_required'
  if (status === 403 || status === 451) return 'forbidden'
  if (status === 404 || status === 410) return 'not_found'
  if (status === 413) return 'too_large'
  return `http_${status}` as ReasonCode
}

/** The SnError that explains why signal was aborted: the reason itself when it is an SnError (deadline), else 'cancelled'. */
export function abortError(signal: AbortSignal): SnError {
  const r: unknown = signal.reason
  if (r instanceof SnError) return r
  if (r && typeof r === 'object' && (r as Error).name === 'TimeoutError') return new SnError('timeout')
  return new SnError('cancelled')
}

export function isAbortLike(e: unknown): boolean {
  return e instanceof SnError ? (e.code === 'timeout' || e.code === 'cancelled') : !!e && typeof e === 'object' && ((e as Error).name === 'AbortError' || (e as Error).name === 'TimeoutError')
}

/** Normalise anything thrown inside a reader into an SnError. */
export function toSnError(e: unknown, signal?: AbortSignal): SnError {
  if (signal?.aborted) {
    if (e instanceof SnError && e.code !== 'cancelled' && e.code !== 'timeout') return e
    return abortError(signal)
  }
  if (e instanceof SnError) return e
  if (e && typeof e === 'object' && ((e as Error).name === 'AbortError' || (e as Error).name === 'TimeoutError')) return new SnError('timeout')
  return new SnError('internal', e instanceof Error ? e.message : String(e))
}

/** Rejects with abortError(signal) as soon as signal aborts, even if p ignores the signal. */
export function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError(signal))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal))
    signal.addEventListener('abort', onAbort, { once: true })
    p.then((v) => { signal.removeEventListener('abort', onAbort); resolve(v) },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e) })
  })
}

/** A signal that aborts with SnError('timeout') after ms, or when parent aborts. Call dispose() when done. */
export function deadline(parent: AbortSignal, ms: number): { signal: AbortSignal; dispose(): void } {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(new SnError('timeout')), ms)
  ;(t as any).unref?.()
  return { signal: AbortSignal.any([parent, ctl.signal]), dispose: () => clearTimeout(t) }
}
