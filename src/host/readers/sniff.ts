/** Real type of an uploaded file from magic bytes (+ name for text formats) (REQ-03.3, 03.4). */
import { open } from 'node:fs/promises'
import { ACCEPTED_MIMES, MIME } from './mime.ts'

const ext = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase()
const TEXT_EXT: Record<string, string> = { csv: MIME.csv, tsv: MIME.csv, md: MIME.md, markdown: MIME.md, mdown: MIME.md, txt: MIME.txt, text: MIME.txt, html: MIME.html, htm: MIME.html, xhtml: MIME.html }

async function readAt(fh: any, pos: number, len: number): Promise<Uint8Array> {
  const buf = new Uint8Array(len)
  const { bytesRead } = await fh.read(buf, 0, len, pos)
  return buf.subarray(0, bytesRead)
}

/** Names in a ZIP central directory (bounded reads). */
async function zipNames(fh: any, size: number): Promise<string[]> {
  const tailLen = Math.min(size, 65_557)
  const tail = await readAt(fh, size - tailLen, tailLen)
  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) return []
  const cdSize = dv.getUint32(eocd + 12, true), cdOff = dv.getUint32(eocd + 16, true)
  if (cdOff === 0xffffffff || cdSize > 8 * 1024 * 1024 || cdOff + cdSize > size) return []
  const cd = await readAt(fh, cdOff, cdSize)
  const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength)
  const names: string[] = []
  let p = 0
  const dec = new TextDecoder()
  while (p + 46 <= cd.length && names.length < 10_000 && cv.getUint32(p, true) === 0x02014b50) {
    const n = cv.getUint16(p + 28, true), x = cv.getUint16(p + 30, true), c = cv.getUint16(p + 32, true)
    names.push(dec.decode(cd.subarray(p + 46, p + 46 + n)))
    p += 46 + n + x + c
  }
  return names
}

export function sniffMediaBytes(b: Uint8Array): string | null {
  const s = (a: number, z: number) => String.fromCharCode(...b.subarray(a, z))
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && s(1, 4) === 'PNG') return 'image/png'
  if (s(0, 6) === 'GIF87a' || s(0, 6) === 'GIF89a') return 'image/gif'
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return 'image/webp'
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12)
    if (brand === 'avif' || brand === 'avis') return 'image/avif'
    if (/^(heic|heix|mif1|msf1)$/.test(brand)) return 'image/heic'
    if (brand === 'qt  ') return 'video/quicktime'
    return 'video/mp4'
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm'
  return null
}

export async function sniffFile(path: string, name: string): Promise<{ mime: string; accepted: boolean }> {
  const fh = await open(path, 'r')
  try {
    const { size } = await fh.stat()
    const head = await readAt(fh, 0, Math.min(size, 8192))
    const ascii = new TextDecoder('latin1').decode(head.subarray(0, 1024))
    let mime: string
    if (ascii.includes('%PDF-')) mime = MIME.pdf
    else if (head[0] === 0x50 && head[1] === 0x4b && (head[2] === 3 || head[2] === 5)) {
      let names = await zipNames(fh, size)
      if (!names.length) names = [new TextDecoder('latin1').decode(head)]
      const has = (p: string) => names.some((n) => n.includes(p))
      mime = has('word/document.xml') ? MIME.docx : has('ppt/presentation.xml') ? MIME.pptx : has('xl/workbook.xml') ? MIME.xlsx : 'application/zip'
    } else if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) mime = 'application/x-ole-storage'   // legacy .doc/.xls/.ppt
    else {
      const media = sniffMediaBytes(head)
      if (media) mime = media
      else {
        const utf16 = (head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)
        const binary = !utf16 && head.some((x) => x === 0)
        if (binary) mime = 'application/octet-stream'
        else {
          const e = ext(name)
          if (TEXT_EXT[e]) mime = TEXT_EXT[e]
          else if (!e && /^\s*(<!doctype html|<html)/i.test(ascii)) mime = MIME.html
          else if (!e) mime = MIME.txt
          else mime = 'text/x-' + e
        }
      }
    }
    return { mime, accepted: ACCEPTED_MIMES.includes(mime) }
  } finally { await fh.close() }
}
