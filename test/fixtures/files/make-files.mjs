// Generates the small office/PDF fixtures used by test/readers (run: node test/fixtures/files/make-files.mjs).
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'
const D = fileURLToPath(new URL('.', import.meta.url))

// ---- PDF: 3 pages, page 2 has no text layer (REQ-04.9) ----
function pdf(pages) {
  const objs = []
  const n = pages.length
  objs.push('<< /Type /Catalog /Pages 2 0 R >>')
  objs.push('<< /Type /Pages /Kids [' + pages.map((_, i) => (3 + i) + ' 0 R').join(' ') + '] /Count ' + n + ' >>')
  pages.forEach((_, i) => objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + (3 + n) + ' 0 R >> >> /Contents ' + (4 + n + i) + ' 0 R >>'))
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  pages.forEach((lines) => {
    const s = lines.length ? 'BT /F1 14 Tf 72 720 Td 18 TL ' + lines.map((l) => '(' + l.replace(/[()\\]/g, (c) => '\\' + c) + ") '").join(' ') + ' ET' : ''
    objs.push('<< /Length ' + s.length + ' >>\nstream\n' + s + '\nendstream')
  })
  let out = '%PDF-1.4\n'
  const offs = []
  objs.forEach((o, i) => { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n' })
  const x = out.length
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info << /Title (Spec-driven notes) /Author (Smart Notes Test) >> >>\nstartxref\n' + x + '\n%%EOF\n'
  return Buffer.from(out, 'latin1')
}
writeFileSync(D + 'sample.pdf', pdf([['Hello PDF page one', 'Specs come before code.'], [], ['Third page text', 'Tests cite requirement IDs.']]))

// ---- DOCX ----
{
  const z = new JSZip()
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>')
  z.file('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Docx Title</dc:title><dc:creator>Ana Writer</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-02T03:04:05Z</dcterms:created></cp:coreProperties>')
  const p = (t, style) => '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') + '<w:r><w:t xml:space="preserve">' + t + '</w:t></w:r></w:p>'
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + p('Agentic coding', 'Heading1') + p('First paragraph about specs.') + p('Second paragraph &amp; tests.') + '</w:body></w:document>')
  writeFileSync(D + 'sample.docx', await z.generateAsync({ type: 'nodebuffer' }))
}

// ---- PPTX: 2 slides in presentation order (slide2.xml listed first), notes on the first ----
{
  const z = new JSZip()
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>')
  z.file('ppt/presentation.xml', '<?xml version="1.0"?><p:presentation ' + NS + '><p:sldIdLst><p:sldId id="256" r:id="rId8"/><p:sldId id="257" r:id="rId7"/></p:sldIdLst></p:presentation>')
  z.file('ppt/_rels/presentation.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>')
  const sp = (lines) => '<p:sp><p:txBody>' + lines.map((l) => '<a:p><a:r><a:t>' + l + '</a:t></a:r></a:p>').join('') + '</p:txBody></p:sp>'
  z.file('ppt/slides/slide2.xml', '<?xml version="1.0"?><p:sld ' + NS + '><p:cSld><p:spTree>' + sp(['Opening slide', 'Why specs matter']) + '</p:spTree></p:cSld></p:sld>')
  z.file('ppt/slides/slide1.xml', '<?xml version="1.0"?><p:sld ' + NS + '><p:cSld><p:spTree>' + sp(['Closing slide']) + '</p:spTree></p:cSld></p:sld>')
  z.file('ppt/slides/_rels/slide2.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>')
  z.file('ppt/notesSlides/notesSlide1.xml', '<?xml version="1.0"?><p:notes ' + NS + '><p:cSld><p:spTree>' + sp(['Say hello to the audience']) + '<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>')
  writeFileSync(D + 'sample.pptx', await z.generateAsync({ type: 'nodebuffer' }))
}

// ---- XLSX: 2 sheets ----
{
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Model', 'Score'], ['alpha', 91], ['beta', 78]]), 'Results')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Note'], ['second | sheet']]), 'Notes')
  writeFileSync(D + 'sample.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
}
writeFileSync(D + 'sample.csv', 'name;city;quote\r\nAna;Lisboa;"says ""hi""; twice"\r\nBo;Berlin;plain\r\n')
writeFileSync(D + 'sample.md', '# Markdown Title\n\nSome *markdown* text.\n')
writeFileSync(D + 'sample.txt', 'Plain text file.\nSecond line.\n')
writeFileSync(D + 'sample.html', '<!doctype html><html lang="en"><head><title>Local HTML</title><meta property="og:title" content="Local HTML Page"><meta name="author" content="Html Author"></head><body><nav>menu</nav><article><h1>Local HTML Page</h1>' + '<p>This is a paragraph of a saved web page that is long enough for Readability to keep it as the main content of the document.</p>'.repeat(4) + '</article></body></html>')
writeFileSync(D + 'image.png', Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'))
writeFileSync(D + 'legacy.doc', Buffer.from('d0cf11e0a1b11ae1000000000000000000000000', 'hex'))
writeFileSync(D + 'fake.pdf.exe', Buffer.from('4d5a90000300000004000000ffff0000', 'hex'))
console.log('fixtures written to', D)
