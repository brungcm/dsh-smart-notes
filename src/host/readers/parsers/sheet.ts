/** XLSX via SheetJS 0.20.3 (CDN build) -> one markdown table per sheet, with row/column/sheet caps. */
import * as XLSX from 'xlsx'
import JSZip from 'jszip'
import { SnError } from '../../contracts.ts'
import { mdTable } from './htmltext.ts'
import { coreProps } from './ooxml.ts'
import { capText, emptyDoc } from './types.ts'
import type { ParseCaps, ParsedDoc } from './types.ts'

export async function parseXlsx(bytes: Uint8Array, caps: ParseCaps): Promise<ParsedDoc> {
  const doc = emptyDoc()
  try { await coreProps(await JSZip.loadAsync(bytes), doc) } catch { /* optional */ }
  let wb: XLSX.WorkBook
  try { wb = XLSX.read(bytes, { type: 'array', dense: true, sheetRows: caps.maxSheetRows + 1, cellFormula: false, cellHTML: false, cellStyles: false, bookVBA: false }) }
  catch (e) { throw new SnError('unsupported', 'unreadable spreadsheet: ' + String((e as Error)?.message ?? e)) }
  const parts: string[] = []
  const names = wb.SheetNames.slice(0, caps.maxSheets)
  if (wb.SheetNames.length > caps.maxSheets) doc.truncated = true
  for (const name of names) {
    const ws = wb.Sheets[name]
    if (!ws) continue
    const rows = (XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, blankrows: false, defval: '' }) as unknown[][])
      .map((r) => r.map((c) => (c == null ? '' : String(c))))
    if (!rows.length) continue
    if (rows.length > caps.maxSheetRows || rows.some((r) => r.length > caps.maxSheetCols)) doc.truncated = true
    const ref = ws['!fullref'] ?? ws['!ref']
    if (ref) { try { const range = XLSX.utils.decode_range(ref); if (range.e.r + 1 > caps.maxSheetRows) doc.truncated = true } catch { /* ignore */ } }
    parts.push(`## Sheet: ${name}\n\n` + mdTable(rows.slice(0, caps.maxSheetRows), caps.maxSheetCols))
  }
  const [t, cut] = capText(parts.join('\n\n'), caps.maxTextChars)
  doc.text = t; doc.truncated = doc.truncated || cut
  return doc
}
