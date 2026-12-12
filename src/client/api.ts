/** Host API client: POST JSON routes with the ApiResult envelope, raw-body upload with progress, file URLs. */
import type { Api, ApiName, ApiResult, Source } from '../shared/types.ts'

export function apiUrl(name: string): string {
  return new URL('api/smart-notes/' + name, document.baseURI).href
}

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) { super(message); this.code = code; this.name = 'ApiError' }
}

export async function call<K extends ApiName>(name: K, req: Api[K]['req']): Promise<Api[K]['res']> {
  let r: Response
  try {
    r = await fetch(apiUrl(name), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), credentials: 'same-origin' })
  } catch (e) {
    throw new ApiError('network', e instanceof Error ? e.message : String(e))
  }
  let j: ApiResult<Api[K]['res']>
  try { j = (await r.json()) as ApiResult<Api[K]['res']> } catch { throw new ApiError('http_' + r.status, 'HTTP ' + r.status) }
  if (!j || typeof j !== 'object') throw new ApiError('internal', 'bad response')
  if (!j.ok) throw new ApiError(j.code || 'internal', j.message || j.code || 'error')
  return j.value
}

export async function hostVersion(): Promise<string | null> {
  try {
    const r = await fetch(apiUrl('version'), { credentials: 'same-origin' })
    if (!r.ok) return null
    const j = (await r.json()) as ApiResult<{ version: string }>
    return j.ok ? j.value.version : null
  } catch { return null }
}

/** 'file?sha=…' becomes an absolute API URL; https URLs pass through; anything else is dropped. */
export function mediaUrl(ref: string | null | undefined): string | null {
  if (!ref) return null
  if (ref.startsWith('file?sha=')) return apiUrl(ref)
  if (/^https:\/\//i.test(ref)) return ref
  if (/^(data|blob):/i.test(ref)) return ref
  return null
}

export function fileUrl(sha: string): string { return apiUrl('file?sha=' + encodeURIComponent(sha)) }

export interface UploadHandle { promise: Promise<Source>; abort(): void }

/** Raw-body upload with progress (research/dsh-api.md §a.4). */
export function upload(noteId: string, file: File, onProgress: (fraction: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest()
  const promise = new Promise<Source>((resolve, reject) => {
    xhr.open('POST', apiUrl('upload?note=' + encodeURIComponent(noteId)))
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream')
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name))
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total) }
    xhr.onerror = () => reject(new ApiError('network', 'network error'))
    xhr.onabort = () => reject(new ApiError('cancelled', 'cancelled'))
    xhr.onload = () => {
      try {
        const j = JSON.parse(xhr.responseText) as ApiResult<{ source: Source }>
        if (j.ok) resolve(j.value.source)
        else reject(new ApiError(j.code, j.message))
      } catch { reject(new ApiError('http_' + xhr.status, 'HTTP ' + xhr.status)) }
    }
    xhr.send(file)
  })
  return { promise, abort: () => xhr.abort() }
}
