/** DOCX (mammoth), PPTX (slides + speaker notes via jszip), Office core properties. */
import JSZip from 'jszip'
import mammoth from 'mammoth'
import { parseHTML } from 'linkedom'
import type { PageText } from '../../../shared/types.ts'
import { SnError } from '../../contracts.ts'
import { htmlToText } from './htmltext.ts'
import { capText, emptyDoc, isoOrNull } from './types.ts'
import type { ParseCaps, ParsedDoc } from './types.ts'

const MAX_XML_BYTES = 20 * 1024 * 1024
const xmlDecode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&')

async function loadZip(bytes: Uint8Array): Promise<JSZip> {
  try { return await JSZip.loadAsync(bytes) } catch { throw new SnError('unsupported', 'not a valid Office file') }
}
async function readXml(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path)
  if (!f) return null
  const size = (f as any)._data?.uncompressedSize
  if (typeof size === 'number' && size > MAX_XML_BYTES) throw new SnError('too_large', 'oversized entry ' + path)
  const s = await f.async('string')
  if (s.length > MAX_XML_BYTES) throw new SnError('too_large', 'oversized entry ' + path)
  return s
}

export async function coreProps(zip: JSZip, doc: ParsedDoc): Promise<void> {
  const xml = await readXml(zip, 'docProps/core.xml').catch(() => null)
  if (!xml) return
  const tag = (t: string) => { const m = new RegExp(`<${t}[^>]*>([^<]*)</${t}>`).exec(xml); return m && m[1].trim() ? xmlDecode(m[1].trim()) : null }
  doc.title = doc.title ?? tag('dc:title')
  doc.author = doc.author ?? tag('dc:creator')
  doc.publishedAt = doc.publishedAt ?? isoOrNull(tag('dcterms:created'))
}

export async function parseDocx(bytes: Uint8Array, caps: ParseCaps): Promise<ParsedDoc> {
  const zip = await loadZip(bytes)
  if (!zip.file('word/document.xml')) throw new SnError('unsupported', 'not a DOCX file')
  const doc = emptyDoc()
  await coreProps(zip, doc)
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) } as any)
  const { document } = parseHTML('<!doctype html><html><body>' + value + '</body></html>')
  const [t, cut] = capText(htmlToText(document.body, caps.maxTextChars + 1), caps.maxTextChars)
  doc.text = t; doc.truncated = cut
  return doc
}

function paragraphs(xml: string): string[] {
  return xml.split(/<\/a:p>/).map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => xmlDecode(m[1])).join('').trim()).filter(Boolean)
}
function relTargets(xml: string | null): Map<string, { target: string; type: string }> {
  const m = new Map<string, { target: string; type: string }>()
  if (!xml) return m
  for (const r of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(r[0])?.[1], target = /\bTarget="([^"]+)"/.exec(r[0])?.[1], type = /\bType="([^"]+)"/.exec(r[0])?.[1] ?? ''
    if (id && target) m.set(id, { target, type })
  }
  return m
}
function resolvePath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = baseDir.split('/').filter(Boolean)
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg) }
  return parts.join('/')
}

/** Slides in presentation order; each slide = one page (text + speaker notes). */
export async function parsePptx(bytes: Uint8Array, caps: ParseCaps): Promise<ParsedDoc> {
  const zip = await loadZip(bytes)
  const pres = await readXml(zip, 'ppt/presentation.xml')
  if (!pres) throw new SnError('unsupported', 'not a PPTX file')
  const doc = emptyDoc()
  await coreProps(zip, doc)
  const rels = relTargets(await readXml(zip, 'ppt/_rels/presentation.xml.rels'))
  let slidePaths = [...pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m) => rels.get(m[1])?.target).filter((t): t is string => !!t).map((t) => resolvePath('ppt', t))
  if (!slidePaths.length) {
    slidePaths = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
  }
  const pages: PageText[] = []
  let total = 0
  for (let i = 0; i < slidePaths.length && i < caps.maxPages; i++) {
    const p = slidePaths[i]
    const xml = (await readXml(zip, p)) ?? ''
    const body = paragraphs(xml).join('\n')
    const name = p.split('/').pop()!
    const srels = relTargets(await readXml(zip, p.replace(/[^/]+$/, '_rels/' + name + '.rels')))
    let notes = ''
    for (const r of srels.values()) {
      if (!/notesSlide/.test(r.type) && !/notesSlide/.test(r.target)) continue
      let nx = (await readXml(zip, resolvePath(p.replace(/\/[^/]+$/, ''), r.target))) ?? ''
      nx = nx.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?type="(?:sldNum|sldImg|hdr|ftr|dt)"[\s\S]*?<\/p:sp>/g, '')
      notes = paragraphs(nx).filter((l) => !/^\d+$/.test(l)).join('\n')
    }
    let text = body + (notes ? (body ? '\n\n' : '') + 'Speaker notes:\n' + notes : '')
    const room = Math.max(0, caps.maxTextChars - total)
    if (text.length > room) { text = text.slice(0, room); doc.truncated = true }
    total += text.length
    pages.push({ page: i + 1, text, noText: !text.trim() })
  }
  if (slidePaths.length > caps.maxPages) doc.truncated = true
  doc.pages = pages
  doc.text = pages.filter((x) => !x.noText).map((x) => `[Slide ${x.page}]\n${x.text}`).join('\n\n')
  return doc
}
