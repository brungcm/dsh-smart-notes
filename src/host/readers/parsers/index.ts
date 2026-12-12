/** Entry used by the worker thread (src/host/worker.ts) and, in tests, in-process. */
import { readFile } from 'node:fs/promises'
import { SnError } from '../../contracts.ts'
import { extractArticle } from './article.ts'
import { parsePdf } from './pdf.ts'
import { parseDocx, parsePptx } from './ooxml.ts'
import { parseXlsx } from './sheet.ts'
import { csvToMarkdown, decodeText } from './text.ts'
import { capText, emptyDoc } from './types.ts'
import type { ParseJob, ParsedDoc } from './types.ts'
import { MIME } from '../mime.ts'

export async function parseJob(job: ParseJob): Promise<ParsedDoc> {
  if (job.type === 'html') return extractArticle(job.html, job.url, job.caps)
  const bytes = new Uint8Array(await readFile(job.path))
  const caps = job.caps
  switch (job.mime) {
    case MIME.pdf: return parsePdf(bytes, caps)
    case MIME.docx: return parseDocx(bytes, caps)
    case MIME.pptx: return parsePptx(bytes, caps)
    case MIME.xlsx: return parseXlsx(bytes, caps)
    case MIME.csv: { const doc = emptyDoc(); const r = csvToMarkdown(decodeText(bytes), caps.maxSheetRows, caps.maxSheetCols); const [t, cut] = capText(r.text, caps.maxTextChars); doc.text = t; doc.truncated = r.truncated || cut; return doc }
    case MIME.txt:
    case MIME.md: {
      const doc = emptyDoc()
      const s = decodeText(bytes).replace(/\r\n?/g, '\n')
      const [t, cut] = capText(s.trim(), caps.maxTextChars)
      doc.text = t; doc.truncated = cut
      if (job.mime === MIME.md) doc.title = /^#\s+(.+)$/m.exec(s)?.[1]?.trim() ?? null
      return doc
    }
    case MIME.html: return extractArticle(decodeText(bytes), 'file:///' + encodeURIComponent(job.name), caps)
    default: throw new SnError('unsupported', 'unsupported file type ' + job.mime)
  }
}
