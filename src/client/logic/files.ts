/** File acceptance on the client (REQ-03.3, 03.4, 03.5, 03.12). The Host checks magic bytes again. Pure. */
import { MAX_UPLOAD_BYTES } from '../../shared/types.ts'

export const ACCEPTED_EXTENSIONS = ['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'txt', 'md', 'markdown', 'html', 'htm'] as const
/** Short list shown to the user in the refusal message. */
export const ACCEPTED_LABEL = 'PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown, HTML'
export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map((e) => '.' + e).join(',')
export const MAX_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))

export type FileCheck = { ok: true } | { ok: false; reason: 'type' | 'size' | 'empty' }

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim())
  return m ? m[1].toLowerCase() : ''
}

export function checkFile(f: { name: string; size: number }): FileCheck {
  if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(extensionOf(f.name))) return { ok: false, reason: 'type' }
  if (f.size > MAX_UPLOAD_BYTES) return { ok: false, reason: 'size' }
  if (f.size <= 0) return { ok: false, reason: 'empty' }
  return { ok: true }
}

export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB'
  return (n / (1024 * 1024)).toFixed(1) + ' MB'
}
